# Правка №4. Себестоимость изделия в заказе считается в единицах рецепта, а не позиции

> Спецификация правки `EDIT-26` реестра [UI-REVAMP](UI-REVAMP.md:57) (строка пакета №3 третьего блока).
> Опирается на диагностику заказчика — [`plans/NOTE-26-COST-UNITS.md`](NOTE-26-COST-UNITS.md:1)
> («резюме заказчика №2»). Ниже — границы, решения (включая ответы на открытые вопросы заметки §7 и
> §7 трекера), контракты по слоям, изменения UI и приёмка, **не реализация**.
>
> Связанные правила: [UI-REVAMP](UI-REVAMP.md:6) («Правила работы», в т.ч. Правило 8 — визуальный гейт,
> Правило 9 — одна спецификация на вызов архитектора). Образец формата — [`plans/EDIT-1-ORDER-EDIT.md`](EDIT-1-ORDER-EDIT.md:1),
> свежий пример пакета — [`plans/EDIT-25-CATALOG-CACHE.md`](EDIT-25-CATALOG-CACHE.md:1).
> Прецедент по снимкам заказа — [`plans/EDIT-6-COST-PRECISION.md`](EDIT-6-COST-PRECISION.md:1) (решение №4).
> Соседние циклы, **не переоткрываются**: [`EDIT-6`](EDIT-6-COST-PRECISION.md:1) (точность строки рецепта),
> [`EDIT-21`](EDIT-21-ORDER-WIZARD.md:1) (мастер заказа).

> **Статус: спецификация готова.** Дата: 2026-12-25. Роли реализации — **две фазы**: **Code** (домен
> `unitCostForUnit`, расширение `ProductCostInfo`, поведение кэша) → **Сode ui** (пересчёт поля в мастере,
> подписи в редакторе рецепта). Визуальный гейт (Правило 8) применяется к фазе Сode ui. Миграция схемы
> **не требуется** (§2, решение 6).
>
> **Связанный код (проверено по актуальному состоянию, 2026-12-25):**
> [`cost.ts:143`](../src/domain/cost.ts:143) (`recipeCost()`), [`cost.ts:170`](../src/domain/cost.ts:170) (`unitProductCost()`),
> [`cost.ts:80`](../src/domain/cost.ts:80) (`RecipeCost.unitCost`), [`money.ts:128`](../src/domain/money.ts:128) (`unitPriceKopecks()`),
> [`units.ts:92`](../src/domain/units.ts:92) (`areUnitsCompatible()`), [`units.ts:115`](../src/domain/units.ts:115) (`convertQuantity()`),
> [`recipes.ts:128`](../src/data/repositories/recipes.ts:128) (`ProductCostInfo`), [`recipes.ts:567`](../src/data/repositories/recipes.ts:567) (`costForProduct()`),
> [`costing.ts:61`](../src/data/repositories/costing.ts:61) (`computeRecipeCost()`),
> [`recipes/store.ts:122`](../src/features/recipes/store.ts:122) (`invalidateByPrefixes()`), [`store.ts:305`](../src/features/recipes/store.ts:305) (`invalidate()`),
> [`store.ts:318`](../src/features/recipes/store.ts:318) (`invalidateRecipeWrite()`), [`hooks.ts:195`](../src/features/recipes/hooks.ts:195) (`useProductCost()`),
> [`WizardSteps.tsx:74`](../src/features/orders/components/wizard/WizardSteps.tsx:74) (`WizardItemCostField`),
> [`orderWizard.ts:266`](../src/features/orders/orderWizard.ts:266) (`newWizardItem()`), [`schema.ts:645`](../src/data/schema.ts:645) (`order_items.unit_cost`),
> [`RecipeForm.tsx:371`](../src/features/recipes/components/RecipeForm.tsx:371) (блок себестоимости), [`ingredientLabels.ts:100`](../src/features/recipes/ingredientLabels.ts:100) (`unitCostLabel()`),
> [`recipePreview.ts:34`](../src/features/recipes/recipePreview.ts:34) (`draftItemLineCost()` — образец единственной точки).

---

## 1. Границы и цель (in scope / out of scope)

**Симптом (подтверждён по коду).** Рецепт с выходом `1000 г` и стоимостью замеса `252 ₽` даёт
себестоимость `0,25 ₽` — `round(batchCost / yieldQty)` с округлением **на грамме**
([`recipeCost()`, `cost.ts:143`](../src/domain/cost.ts:143) → [`unitProductCost()`, `cost.ts:170`](../src/domain/cost.ts:170) →
[`unitPriceKopecks()`, `money.ts:128`](../src/domain/money.ts:128)). В мастере это число кладётся в поле
«Себестоимость за единицу» **как есть** ([`WizardSteps.tsx:103`](../src/features/orders/components/wizard/WizardSteps.tsx:103))
и **не пересчитывается** при смене единицы позиции (`кг`/`шт`/`л`/`мл`) — занижение **в 1000 раз**.
Дополнительно после правки рецепта поле показывает **старое** значение до повторного захода.

**Корень №1 (подтверждён).** На пути «рецепт → позиция заказа» **отсутствует пересчёт единиц**:

- `RecipeCost.unitCost` ([`cost.ts:80`](../src/domain/cost.ts:80)) — себестоимость за 1 единицу `yieldUnit`,
  но сама `yieldUnit` в [`RecipeCost`](../src/domain/cost.ts:73) не хранится;
- [`ProductCostInfo`](../src/data/repositories/recipes.ts:128) несёт только `productId`, `unitCost`,
  `ingredientsCost`, `laborCost`, `recommendedPrice` — **нет** `batchCost`/`yieldQty`/`yieldUnit`;
- [`costForProduct()`, `recipes.ts:567`](../src/data/repositories/recipes.ts:567) **не знает целевой единицы** и отдаёт
  `cost.unitCost` «как есть» ([`recipes.ts:614`](../src/data/repositories/recipes.ts:614));
- [`WizardItemCostField`, `WizardSteps.tsx:74`](../src/features/orders/components/wizard/WizardSteps.tsx:74) подставляет значение
  напрямую; единица позиции независима и по умолчанию `pcs` ([`newWizardItem()`, `orderWizard.ts:271`](../src/features/orders/orderWizard.ts:271));
  [`order_items.unit_cost`, `schema.ts:645`](../src/data/schema.ts:645) — копейки за 1 единицу **позиции**;
- [`convertQuantity()`, `units.ts:115`](../src/domain/units.ts:115) и [`areUnitsCompatible()`, `units.ts:92`](../src/domain/units.ts:92)
  в этом пути **не вызываются** — правило «несовместимые величины дают `null`, а не похожее число»
  ([`units.ts:110`](../src/domain/units.ts:110)) нарушено.

**Корень №2 (подтверждён).** «Устаревший» кэш отдаёт старое значение, а поле подставляется один раз:

- [`invalidate()`, `store.ts:305`](../src/features/recipes/store.ts:305) → [`invalidateByPrefixes()`, `store.ts:122`](../src/features/recipes/store.ts:122)
  только ставит `stale: true`; данные `state.costs[pid]` **не удаляются**;
- [`useProductCost()`, `hooks.ts:195`](../src/features/recipes/hooks.ts:195) возвращает `state.costs[validId]`
  ([`hooks.ts:216`](../src/features/recipes/hooks.ts:216)) — **старое** значение; перечитка фоновая, по `info.isStale`
  ([`hooks.ts:211`](../src/features/recipes/hooks.ts:211));
- одноразовый `applied`-флаг ([`WizardSteps.tsx:90`](../src/features/orders/components/wizard/WizardSteps.tsx:90),
  защита [`:95`](../src/features/orders/components/wizard/WizardSteps.tsx:95), `applied.current = true` на
  [`:101`](../src/features/orders/components/wizard/WizardSteps.tsx:101)) **не даёт обновить поле** после фоновой перечитки.

**Что работает корректно и не трогается.** Смена цены ингредиента: [`invalidateRecipeWrite()`](../src/features/recipes/store.ts:318)
и [`applyPriceChange`](../src/features/recipes/store.ts:373) помечают `recipes|…`, снимки строк обновляются транзакцией.

**Цель.** Считать себестоимость позиции делением стоимости замеса на выход, **приведённый к единице
позиции**; сделать пересчёт **единственной чистой доменной функцией**; не «залипать» на устаревшем
значении и **не перебивать ручную правку** пользователя.

### Объём правки (in scope)

- **домен** — новая чистая функция [`unitCostForUnit()`](../src/domain/cost.ts:1) как **единственная точка**
  пересчёта себестоимости на произвольную единицу; [`convertQuantity()`](../src/domain/units.ts:115) как
  единственный пересчёт количеств;
- **данные** — расширение [`ProductCostInfo`](../src/data/repositories/recipes.ts:128) полями
  `batchCost`/`yieldQty`/`yieldUnit`; [`costForProduct()`](../src/data/repositories/recipes.ts:567) отдаёт батч и выход «как есть»;
- **кэш** — инвалидация удаляет устаревшие записи `costs`, чтобы [`useProductCost()`](../src/features/recipes/hooks.ts:195)
  не отдавал заведомо устаревшее значение (не «залипал»);
- **UI мастера** — пересчёт `unitCost` при смене `items.${index}.unit`; ручную правку не перебивать;
  подсказка при несовместимой единице;
- **UI рецепта** — подписи [`unitCostLabel()`](../src/features/recipes/ingredientLabels.ts:100) под новую
  семантику; опционально «≈ … за 1 …»; **значения не менять**;
- тесты домена, репозитория, стора и мастера (§5).

### Вне объёма (out of scope)

- **схема и миграции** — **не меняются**: форма данных достаточна, новых колонок нет (§2, решение 6);
- **пересчёт уже сохранённых снимков** `order_items.unit_cost` / `orders.cost_snapshot` — **не делается**
  (прецедент [`EDIT-6`](EDIT-6-COST-PRECISION.md:1), решение №4; §2, решение 6);
- **формула строки рецепта и `recipeCost()`** — не меняются: `unitCost` остаётся себестоимостью за 1 единицу
  выхода; добавляется только пересчёт к единице позиции (§2, решение 1);
- **`orders.ts` / `margin.ts`** — типы и суммы заказа не меняются; заказ получает уже исправленное значение
  через позицию;
- **`base_unit_price` и справочник ингредиентов** — не затрагиваются (решение [`EDIT-6`](EDIT-6-COST-PRECISION.md:1) №5);
- переоткрытие завершённых `EDIT-*` — запрещено.

---

## 2. Ключевые решения и обоснования

1. **Единица первична: себестоимость позиции — это `batchCost`, делённый на выход в единице позиции.**
   Себестоимость одной единицы позиции считается так:

   ```
   unitCostForUnit(batchCost, yieldQty, yieldUnit, targetUnit)
     = round(batchCost / convertQuantity(yieldQty, yieldUnit, targetUnit))
   ```

   `yieldQty` — сколько единиц изделия даёт рецепт; `convertQuantity(yieldQty, yieldUnit, targetUnit)`
   переводит выход в единицу позиции; деление даёт себестоимость одной единицы позиции. При
   `yieldQty = 1000`, `yieldUnit = g`, `batchCost = 25200`: для `kg` → `25200` (252 ₽), для `g` → `25`
   (0,25 ₽). Прежняя формула `round(batchCost / yieldQty)` — это частный случай `targetUnit === yieldUnit`
   ([`recipeCost()`, `cost.ts:160`](../src/domain/cost.ts:160)); в позиции единица иная, поэтому нужен пересчёт.

2. **Новая чистая функция `unitCostForUnit()` — единственная точка пересчёта (принцип «одна формула на
   понятие»).** Она живёт в [`cost.ts`](../src/domain/cost.ts:1) рядом с [`unitProductCost()`](../src/domain/cost.ts:170) и
   [`ingredientLineCost()`](../src/domain/cost.ts:96), вызывается **всеми** потребителями (репозиторий, хук, UI мастера) —
   ни в репозитории, ни в UI формула не дублируется. Образец приёма — [`draftItemLineCost()`](../src/features/recipes/recipePreview.ts:34):
   тонкая обёртка, собирающая вход домена из «сырых» полей.

3. **Несовместимые единицы → `null`, а не «похожее» число.** Пересчёт опирается на
   [`convertQuantity()`, `units.ts:115`](../src/domain/units.ts:115): несовместимые величины (например `pcs` к массе)
   дают `null` ([`units.ts:110`](../src/domain/units.ts:110)), и `unitCostForUnit()` в этом случае тоже возвращает `null`.
   `null` означает «себестоимость в этой единице не определена»; это значение UI показывает как подсказку,
   а не подставляет числом.

4. **`ProductCostInfo` расширяется до «батч + выход + единица» — репозиторий перестаёт навязывать единицу.**
   Поля `batchCost`, `yieldQty`, `yieldUnit` передаются «как есть» из рецепта; поле `unitCost` сохраняется
   для обратной совместимости (себестоимость за 1 единицу выхода). Пересчёт к единице позиции делается
   вызывающей стороной через `unitCostForUnit()`, а не репозиторием — репозиторий не знает единицу позиции.

5. **Кэш: не «залипать», но и не перебивать ручную правку.** Две причины «залипания» устраняются раздельно:
   - *данные:* [`invalidate()`](../src/features/recipes/store.ts:305) при инвалидации ключей `recipes|cost|<pid>`
     **удаляет** соответствующие записи `state.costs[pid]`, а не только помечает `stale` — тогда
     [`useProductCost()`](../src/features/recipes/hooks.ts:195) не отдаёт заведомо устаревшее значение, а ждёт
     перечитывания (уже реализовано фоном по `info.isStale`, [`hooks.ts:211`](../src/features/recipes/hooks.ts:211));
   - *UI:* одноразовый `applied`-флаг заменяется правилом «обновляем значение, пока оно остаётся
     авто-значением из рецепта». Маркер «источника» уже есть — [`WizardItem['unitCostSource']`](../src/features/orders/orderWizard.ts:41):
     `'recipe'` означает «подставлено авто», ручная правка его снимает ([`WizardSteps.tsx:129`](../src/features/orders/components/wizard/WizardSteps.tsx:129)).
     Значит поле обновляется, **пока метка `'recipe'` стоит** (пользователь не правил) или пока поле пустое;
     как только пользователь отредактировал значение, метка снята — авто-подстановка молчит.

6. **Миграция снимков `order_items.unit_cost` НЕ делается — только новые заказы (прецедент `EDIT-6`,
   решение №4).** Обоснование:
   - `order_items.unit_cost` и `orders.cost_snapshot` — **снимки на момент оформления**; суммы прошлых заказов
     должны оставаться прежними (комментарий [`schema.ts:624`](../src/data/schema.ts:624): «снимки: изделие
     переименовали или переоценили, а за прошлый месяц сумма должна остаться прежней»);
   - инвалидация стора рецептов **намеренно не адресует заказы** — «снимки заказов неприкосновенны»
     ([`store.ts:9`](../src/features/recipes/store.ts:9), [`keys.ts:19`](../src/features/recipes/keys.ts:19), §7.1 `STAGE-4-RECIPES.md`);
   - пересчёт задним числом изменил бы маржу завершённых заказов и разошёлся бы с сохранённым
     `orders.cost_snapshot` (`Σ(qty × unit_cost)`), что нарушило бы принцип сходимости снимка;
   - [`EDIT-6`](EDIT-6-COST-PRECISION.md:1) уже принял ровно это решение для точности себестоимости:
     правка действует на новые значения, снимки оформленных заказов не пересчитываются.
   Правка включается для **новых** заказов/позиций и для позиций, чью единицу пользователь меняет в
   мастере. Миграционных тестов не требуется (схема не меняется).

7. **Подписи в редакторе рецепта приводятся к семантике единицы выхода.** [`unitCostLabel()`](../src/features/recipes/ingredientLabels.ts:100)
   уже даёт «Себестоимость одного килограмма» по `yieldUnit` — семантика корректна, значения не меняются.
   Дополнительно допускается справочная подпись «≈ … за 1 кг/шт» (необязательно, §4.2) — как и в
   [`EDIT-6`](EDIT-6-COST-PRECISION.md:1) §4.3, справочные значения помечаются явно.

---

## 3. Контракты по слоям

### 3.1. Домен `src/domain/cost.ts`

Новая чистая функция — **единственная точка** пересчёта себестоимости на произвольную единицу:

```ts
/**
 * Себестоимость одной единицы изделия в целевой единице:
 * `round(batchCost / convertQuantity(yieldQty, yieldUnit, targetUnit))`.
 *
 * Выход рецепта приводится к единице позиции доменной `convertQuantity()`:
 * `unitCost(kg) = unitCost(g) × 1000`. Несовместимые величины (`kg` к `pcs`)
 * дают `null`, а не «похожее» число — молчаливое допущение это источник двух
 * разных себестоимостей одного изделия. Некорректный вход (не конечное,
 * отрицательное, нулевой выход) также даёт `null`.
 */
export function unitCostForUnit(
  batchCost: Kopecks,
  yieldQty: number,
  yieldUnit: Unit,
  targetUnit: Unit,
): Kopecks | null {
  const yieldInTarget = convertQuantity(yieldQty, yieldUnit, targetUnit);
  if (yieldInTarget === null || yieldInTarget <= 0) return null;
  if (!Number.isFinite(batchCost) || batchCost < 0) return null;
  return roundKopecks(batchCost / yieldInTarget);
}
```

- добавляется импорт `convertQuantity`/`Unit` из `./units` (модуль остаётся чистым, без React и БД);
- [`unitProductCost()`](../src/domain/cost.ts:170) и [`recipeCost()`](../src/domain/cost.ts:143) **не меняются**:
  `RecipeCost.unitCost` остаётся себестоимостью за 1 единицу `yieldUnit`;
- дублирования формулы нет: сложение строк, труд, `unitCost` — по-прежнему в [`recipeCost()`](../src/domain/cost.ts:143),
  а пересчёт в единицу позиции — только в `unitCostForUnit()`.

### 3.2. Данные `src/data/repositories/recipes.ts`

Расширение [`ProductCostInfo`](../src/data/repositories/recipes.ts:128):

```ts
/** Авто-себестоимость изделия для позиции заказа. */
export interface ProductCostInfo {
  productId: string;
  /** Себестоимость всего замеса (копейки), «как есть» из рецепта. */
  batchCost: number;
  /** Сколько единиц изделия даёт рецепт. */
  yieldQty: number;
  /** Единица выхода рецепта. */
  yieldUnit: Unit;
  /** Себестоимость одной единицы выхода: `round(batchCost / yieldQty)`. */
  unitCost: number;
  ingredientsCost: number;
  laborCost: number;
  /** Рекомендуемая цена единицы выхода по целевой марже. */
  recommendedPrice: number;
}
```

[`costForProduct()`, `recipes.ts:567`](../src/data/repositories/recipes.ts:567):

- в select заголовка рецепта ([`recipes.ts:569`](../src/data/repositories/recipes.ts:569)) **добавляется** `yieldUnit`
  (`recipes.yieldUnit`);
- возвращаемый объект ([`recipes.ts:612`](../src/data/repositories/recipes.ts:612)) пополняется `batchCost: cost.batchCost`,
  `yieldQty: row.yieldQty`, `yieldUnit: row.yieldUnit`;
- `unitCost`/`ingredientsCost`/`laborCost`/`recommendedPrice` — без изменений (обратная совместимость);
- расчёт (`computeRecipeCost`, [`costing.ts:61`](../src/data/repositories/costing.ts:61)) не меняется: репозиторий
  отдаёт батч и выход «как есть», пересчёт к единице позиции делает вызывающая сторона.

Репозиторий заказов ([`orders.ts`](../src/data/repositories/orders.ts:1)) и схема — **не меняются**.

### 3.3. Кэш и хуки `src/features/recipes/store.ts`, `hooks.ts`

- [`invalidate()`](../src/features/recipes/store.ts:305): помимо простановки `stale` (существующий
  [`invalidateByPrefixes()`](../src/features/recipes/store.ts:122)) **удаляет устаревшие записи `costs`** для ключей,
  начинающихся с [`RECIPES_COST_PREFIX`](../src/features/recipes/keys.ts:46) (`recipes|cost|<pid>`). Логика: раз
  данные помечены устаревшими, отдавать их как «готовые» нельзя — пусть [`useProductCost()`](../src/features/recipes/hooks.ts:195)
  дождётся фонового перечитывания. Ключи заказов (`orders|…`, `today|…`, `calendar|…`) по-прежнему не
  адресуются ([`store.ts:9`](../src/features/recipes/store.ts:9), инвариант сохраняется);
- [`useProductCost()`, `hooks.ts:195`](../src/features/recipes/hooks.ts:195): поведение **не меняется** (возвращает
  `state.costs[validId]`, `undefined` — изделие без активного рецепта; фоновая перечитка по `info.isStale`,
  [`hooks.ts:211`](../src/features/recipes/hooks.ts:211)). После удаления записи on `invalidate` хук отдаёт
  актуальное значение после перечитки, а не «залипшее» старое;
- `RECIPE_CACHE_PREFIXES` ([`store.ts:74`](../src/features/recipes/store.ts:74)) **не расширяется** (заказы неприкосновенны).

Контракт «не перебивать ручную правку» живёт в UI (§4.1) и опирается на уже существующую метку
[`unitCostSource`](../src/features/orders/orderWizard.ts:41) — новые поля состояния не вводятся.

### 3.4. Схема и миграция

**Не меняются.** Миграция не создаётся: форма данных достаточна, расширение `ProductCostInfo` — производная
величина над уже существующими колонками `recipes.yield_qty`/`yield_unit`, `orders_items.unit_cost` остаётся
целыми копейками за единицу позиции. Миграционные тесты не требуются (§2, решение 6).

---

## 4. Изменения UI

### 4.1. Мастер заказа — [`WizardItemCostField`, `WizardSteps.tsx:74`](../src/features/orders/components/wizard/WizardSteps.tsx:74)

- **Пересчёт при смене единицы.** Поле больше не подставляет `cost.unitCost` напрямую: значение считается
  через [`unitCostForUnit(batchCost, yieldQty, yieldUnit, unit)`](../src/domain/cost.ts:1), где `unit` — текущая
  `items.${index}.unit`. В зависимости эффекта добавляется `unit`, поэтому смена единицы позиции
  (переключатель [`:202`–`:209`](../src/features/orders/components/wizard/WizardSteps.tsx:202)) пересчитывает себестоимость.
- **Ручную правку не перебивать.** Вместо одноразового `applied`-флага
  ([`:90`](../src/features/orders/components/wizard/WizardSteps.tsx:90), [`:95`](../src/features/orders/components/wizard/WizardSteps.tsx:95),
  [`:101`](../src/features/orders/components/wizard/WizardSteps.tsx:101)) — правило на существующей метке `source`:
  - если `unitCostSource === 'recipe'` — значение пришло авто; пока метка стоит, поле держим **актуальным**
    (пересчёт при смене единицы и после перечитки рецепта), обновляя только при реальном изменении значения;
  - если поле **пустое** и авто-значение доступно — подставляем и ставим метку `'recipe'`;
  - если поле **непустое без метки** (`unitCostSource === undefined`) — это ручная правка: **не трогаем**
    (существующее снятие метки на [`:129`](../src/features/orders/components/wizard/WizardSteps.tsx:129) сохраняется).
- **Несовместимая единица.** Когда `unitCostForUnit()` вернул `null` (единица позиции несовместима с выходом
  рецепта, например `шт` к массе), поле **не заполняется числом**; через `hint` [`Field`](../src/ui/Field.tsx:1)
  выводится подсказка вида «Себестоимость недоступна: единица позиции несовместима с рецептом». Поле остаётся
  редактируемым (ручной ввод допустим).
- Подпись «из рецепта»/hint ([`:120`–`:124`](../src/features/orders/components/wizard/WizardSteps.tsx:120)) сохраняется;
  формулировки подстройки при необходимости (единица выхода vs единица позиции).

### 4.2. Редактор рецепта — [`RecipeForm.tsx:371`](../src/features/recipes/components/RecipeForm.tsx:371)

- Значения блока себестоимости (ингредиенты / труд / батч / «Себестоимость одного …», рекомендуемая цена)
  **не меняются** — расчёт идёт по хардкоду `yieldUnit`/`yieldQty` и по-прежнему корректен.
- Подпись [`unitCostLabel()`](../src/features/recipes/ingredientLabels.ts:100) уже отражает **единицу выхода**
  («Себестоимость одного килограмма», [`:91`](../src/features/recipes/ingredientLabels.ts:91)) — семантика соответствует
  правке; менять текст не требуется.
- **Опционально (справочно):** рядом с «Себестоимость одного …» допускается подпись «≈ … за 1 кг/шт» по
  образцу [`EDIT-6`](EDIT-6-COST-PRECISION.md:1) §4.3 — справочное значение помечается явно (`≈`). Это
  необязательный визуальный штрих; при реализации — в рамках визуального гейта.

### 4.3. Что НЕ меняется

- `order_items.unit_cost`, `orders.cost_snapshot` — формат и типы;
- [`newWizardItem()`, `orderWizard.ts:266`](../src/features/orders/orderWizard.ts:266) — дефолты позиции (единица
  `pcs`, пустая себестоимость);
- [`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:326) — сборка `CreateOrderItemInput` (`unitCost` — копейки
  за единицу позиции, без изменений);
- [карточка заказа](EDIT-19-ORDER-CARD.md:1), маржа ([`margin.ts`](../src/domain/margin.ts:1)), деньги ([`MoneyText`](../src/ui/MoneyText.tsx:1)).

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
| --- | --- | --- |
| Домен | [`src/domain/__tests__/cost.test.ts`](../src/domain/__tests__/cost.test.ts:1) | `unitCostForUnit()`: `1000 г` / `25200` → `kg` = `25200`, `g` = `25`, `pcs` = `null`; согласованность `unitCost(kg) = unitCost(g) × 1000`; `yieldUnit === targetUnit` совпадает с [`unitProductCost()`](../src/domain/cost.ts:170); нулевой/отрицательный/нечисловой вход → `null` |
| Домен | [`src/domain/__tests__/units.test.ts`](../src/domain/__tests__/units.test.ts:1) | согласованность пересчёта выхода: `convertQuantity(1000,'g','kg') = 1`, `convertQuantity(1000,'g','g') = 1000` (регрессия базы пересчёта) |
| Данные | [`src/data/__tests__/recipes.test.ts`](../src/data/__tests__/recipes.test.ts:784) | `costForProduct()` отдаёт `batchCost`/`yieldQty`/`yieldUnit` вместе с `unitCost`; пересчёт через `unitCostForUnit()` из этих полей даёт приёмочные значения (`кг`/`г`) |
| Кэш | [`src/features/recipes/__tests__/store.test.ts`](../src/features/recipes/__tests__/store.test.ts:1) | `invalidate()` **удаляет** `costs` по ключам `recipes\|cost\|…` (не «залипает»); ключи заказов не адресуются ([`RECIPE_CACHE_PREFIXES`](../src/features/recipes/store.ts:74) не расширены) |
| Мастер | [`src/features/orders/__tests__/orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:1) | снимок `Σ(qty × unit_cost)` сходится ([`:641`](../src/features/orders/__tests__/orderWizard.test.ts:641)); `unitCostSource`-семантика: значение из рецепта пересчитывается, ручная правка не перетирается |

Правило проекта: расчёт проверяется доменом, а не копией формулы в тесте; миграционных тестов нет
(схема не меняется).

---

## 6. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграции не создаются — миграционные тесты и `npm run db:generate` **не требуются** (§2, решение 6).
Полный набор — [`npm run check`](package.json:21). Фаза Сode ui проходит визуальный гейт (Правило 8) **до**
прогона проверок.

---

## 7. Критерии приёмки

- [ ] Рецепт: `yieldQty = 1000`, `yieldUnit = g`, `batchCost = 25200` коп.
  - [ ] Позиция с единицей `кг` → `unitCost = 25200` (252 ₽);
  - [ ] единица `г` → `25` (0,25 ₽);
  - [ ] несовместимая единица (`шт` к массе) → `null` и подсказка, **а не число**.
- [ ] Единицы позиции `г` и `кг` дают согласованные результаты: `unitCost(кг) = unitCost(г) × 1000`.
- [ ] Пересчёт себестоимости в единицу позиции выполняется **единственной** доменной функцией
  [`unitCostForUnit()`](../src/domain/cost.ts:1); в репозитории и UI формула не дублируется.
- [ ] `ProductCostInfo` несёт `batchCost`/`yieldQty`/`yieldUnit`; [`costForProduct()`](../src/data/repositories/recipes.ts:567)
  отдаёт батч и выход «как есть» (§3.2).
- [ ] После «Сохранить изменения» в рецепте и **без перезахода** в редактирование изделия мастер заказа
  показывает **новую** себестоимость: [`invalidate()`](../src/features/recipes/store.ts:305) удаляет устаревшие
  `costs`, поле обновляется ([`useProductCost()`](../src/features/recipes/hooks.ts:195) + правило §4.1).
- [ ] **Ручная правка** себестоимости в позиции **не перетирается** фоновой перечиткой (метка
  [`unitCostSource`](../src/features/orders/orderWizard.ts:41) снята — авто-подстановка молчит).
- [ ] Смена цены ингредиента работает как прежде ([`applyPriceChange`](../src/features/recipes/store.ts:370),
  [`invalidateRecipeWrite()`](../src/features/recipes/store.ts:318)) — регрессии нет.
- [ ] Снимки сохранённых заказов (`order_items.unit_cost`, `orders.cost_snapshot`) **не пересчитываются**;
  миграция не создаётся (§2, решение 6; прецедент [`EDIT-6`](EDIT-6-COST-PRECISION.md:1) решение №4).
- [ ] Схема и миграции не менялись; ключи заказов инвалидацией не адресуются
  ([`RECIPE_CACHE_PREFIXES`](../src/features/recipes/store.ts:74) не расширены).
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` — зелёные; тесты домена
  [`cost.test.ts`](../src/domain/__tests__/cost.test.ts:1), [`units.test.ts`](../src/domain/__tests__/units.test.ts:1),
  репозитория [`recipes.test.ts`](../src/data/__tests__/recipes.test.ts:784) и стора
  [`store.test.ts`](../src/features/recipes/__tests__/store.test.ts:1) дополнены кейсами на единицы и на
  обновление после правки рецепта.

---

## 8. Открытые вопросы — ответы

1. **Миграция сохранённых `order_items.unit_cost` — нужна?** **Нет.** Снимки прошлых заказов не
   пересчитываются: правка действует только на новые заказы/позиции (и на позиции, чью единицу меняет
   пользователь). Обоснование — §2, решение 6; прецедент [`EDIT-6`](EDIT-6-COST-PRECISION.md:1), решение №4
   («снимки не пересчитываются»), подкреплённый инвариантом «снимки заказов неприкосновенны»
   ([`store.ts:9`](../src/features/recipes/store.ts:9), [`keys.ts:19`](../src/features/recipes/keys.ts:19)).
2. **«Залипание» кэша — удалять данные или ждать актуальности?** Оба приёма заметки §4.6 объединены:
   инвалидация **удаляет** устаревшие `costs` (§3.3), а UI-правило обновляет поле, **пока пользователь не
   правил** (§4.1). Перебивание ручной правки исключено по построению.
3. **Где именно живёт пересчёт?** Только в домене — [`unitCostForUnit()`](../src/domain/cost.ts:1) (§2, решение 2);
   репозиторий отдаёт «сырые» `batchCost`/`yieldQty`/`yieldUnit` (§3.2), UI вызывает ту же функцию.

---

## 9. Рекомендованный порядок реализации

```mermaid
flowchart LR
    A[Фаза Code] --> B[Фаза Сode ui]
    A --> A1[cost.ts unitCostForUnit]
    A --> A2[ProductCostInfo + costForProduct]
    A --> A3[invalidate удаляет costs]
    B --> B1[WizardItemCostField пересчёт по единице]
    B --> B2[Не перебивать ручную правку]
    B --> B3[Подписи в редакторе рецепта]
```

1. **Фаза Code** (домен/данные/кэш) — [`unitCostForUnit()`](../src/domain/cost.ts:1), расширение
   [`ProductCostInfo`](../src/data/repositories/recipes.ts:128) и [`costForProduct()`](../src/data/repositories/recipes.ts:567),
   удаление устаревших `costs` в [`invalidate()`](../src/features/recipes/store.ts:305); тесты домена/данных/кэша.
2. **Фаза Сode ui** (визуальный слой) — пересчёт поля в [`WizardItemCostField`](../src/features/orders/components/wizard/WizardSteps.tsx:74),
   правило «не перебивать ручную правку», подсказка при несовместимой единице; подписи в
   [`RecipeForm.tsx`](../src/features/recipes/components/RecipeForm.tsx:371). Визуальный гейт (Правило 8), затем
   `tsc` / `lint` / `test`.

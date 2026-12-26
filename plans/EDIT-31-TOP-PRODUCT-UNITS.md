# Правка №3 пакета (группа II). Финансы: топ изделий с единицами измерения

> Спецификация правки `EDIT-31` третьего пакета UI-REVAMP (строка реестра [`plans/UI-REVAMP.md`](UI-REVAMP.md:69)). Развивает блок топов [`TopsBlock`](../src/features/finance/components/TopsBlock.tsx:1) из [этапа 5 «Финансы»](STAGE-5-FINANCE.md) (фаза 5.4, §7.2). В строке топа изделия количество показывается **вместе с единицей измерения**; одно изделие может продаваться в разных единицах — тогда под ним **несколько** записей «Продано», а изделие **не дублируется**; `г/кг` нормализуется к `кг`, `мл/л` — к `л`; сумма на изделие — **одна общая**.

> **Статус: готова.** Дата: 2026-12-26 (один вызов архитектора — Правило 9). Цель: доменный агрегат по единицам (единица → количество на изделие) с нормализацией через [`units.ts`](../src/domain/units.ts:1) + UI с несколькими строками «Продано». **Реализация:** Code (домен/сервис) → Сode ui (строки топа). **Связанная правка:** `EDIT-13` ([`plans/EDIT-13-PIE-CHART.md`](EDIT-13-PIE-CHART.md:1)) — общий источник данных `financeSummary`/`FinanceOrder`; топы `EDIT-13` не затрагивает и данным циклом **не переоткрывается**.

> **ЦИКЛ ЗАВЕРШЁН (2026-12-26).** Реализовано в двух фазах: **Code** (домен/сервис/модель) + **Сode ui** (список «Продано»). Приёмка в Expo Go (Правило 8) — **пройдена заказчиком отдельным шагом** (единицы дописаны, изделие не дублируется, нормализация `г/кг` и `мл/л`, до трёх записей «Продано», общая сумма; итерация гейта — выравнивание строки). Проверки: `npx tsc --noEmit` — 0, `npx expo lint` — 0, `npm test` — **87 suites / 1617 tests passed**. Схема БД, миграции, ключи кэша и формулы не менялись (единица позиции — снимок `order_items.unit`, прецедент `EDIT-26`). **Граница фаз Code/Сode ui перекрылась по необходимости:** в фазе Code внесена минимальная механическая правка [`TopList`](../src/features/finance/components/TopsBlock.tsx:52) (замена `TopRow.subtitle` → `details`, иначе `tsc` был бы красным); визуальная шлифовка строк — фаза Сode ui.

> **Связи.** Задание — [`plans/TASK-UI-REVAMP-3.md`](TASK-UI-REVAMP-3.md:229) §5 «EDIT-31», §7 (открытый вопрос: форма доменного агрегата по единицам; нормализация `г↔кг`/`мл↔л`). Реестр и «Правила работы» (Правило 8 — визуальный гейт, Правило 9 — одна спецификация на вызов архитектора) — [`plans/UI-REVAMP.md`](UI-REVAMP.md:6). Прецедент нормализации единиц — [`plans/EDIT-26-COST-UNITS.md`](EDIT-26-COST-UNITS.md:1) (единица первична, пересчёт через `convertQuantity`, единственная точка).

> **Не переоткрывает завершённые циклы.** Решения [`EDIT-30`](EDIT-30-MY-INCOME.md:1) (график «Мои доходы» — завершён), `EDIT-28` (реактивность НПД — завершена), [`EDIT-26`](EDIT-26-COST-UNITS.md:1) (нормализация единиц себестоимости) **сохраняются**. Формулы выручки/прибыли/налога не пересматриваются. Правка **не смешивается** с `EDIT-30` (график), `EDIT-32` (заголовок «Финансы» и чистка блоков), `EDIT-33` (экспорт), `EDIT-28` (реактивность). Схема БД и миграции **не меняются** (§4.4).

---

## 1. Границы и цель (in scope / out of scope)

**Сквозной сценарий.** Кондитер открывает «Финансы» и видит блок **«Топ изделий»**. Под названием изделия стоит подпись «Продано: …» с **единицей измерения**. Если изделие продавалось и на вес, и поштучно — изделие показано **один раз**, а под ним **несколько** строк «Продано» (например, «Продано: 1,5 кг» и «Продано: 3 шт.»). Вес всегда в **кг** (`г` приведены), объём всегда в **л** (`мл` приведены), штуки — в **шт.** Сумма справа — **одна общая** на изделие по всем единицам.

**Текущее состояние (проверено по коду):**

- [`topProducts()`](../src/domain/finance.ts:484) агрегирует по `productId`/имени, **суммирует `qty` без учёта единиц** ([`finance.ts:509`](../src/domain/finance.ts:509)); строка топа несёт одно поле `quantity: number` ([`TopProduct`](../src/domain/finance.ts:456), [`finance.ts:463`](../src/domain/finance.ts:463));
- [`FinanceOrderItem`](../src/domain/finance.ts:169) несёт `productId/name/qty/unitPrice`, но **не несёт `unit`** ([`finance.ts:169-178`](../src/domain/finance.ts:169)); источник единицы позиции — [`OrderDetailItem.unit: Unit`](../src/data/repositories/shared.ts:91) — существует, но сервис [`toFinanceOrder()`](../src/features/finance/service.ts:138) **не пробрасывает** его в домен;
- единицы и пересчёт живут в [`src/domain/units.ts`](../src/domain/units.ts:1): [`UNITS`](../src/domain/units.ts:31), [`unitDimension()`](../src/domain/units.ts:82), [`BASE_UNITS`](../src/domain/units.ts:46), [`areUnitsCompatible()`](../src/domain/units.ts:92), [`convertQuantity()`](../src/domain/units.ts:115), [`toBaseUnits()`](../src/domain/units.ts:103). **Нет** функции «крупной» единицы отображения (`кг`/`л`/`шт.`);
- строки топа строит [`topProductRows()`](../src/features/finance/financeView.ts:828): одна `subtitle` `Продано: ${formatQuantityView(quantity)}` **без единицы**; [`formatQuantityView()`](../src/features/finance/financeView.ts:165) — формат числа («1,5»);
- UI — [`TopsBlock`](../src/features/finance/components/TopsBlock.tsx:1): [`TopList`](../src/features/finance/components/TopsBlock.tsx:52) рендерит **одну** строку подписи ([`TopsBlock.tsx:86`](../src/features/finance/components/TopsBlock.tsx:86)) и сумму [`MoneyText`](../src/ui/MoneyText.tsx:1) справа ([`TopsBlock.tsx:88`](../src/features/finance/components/TopsBlock.tsx:88));
- подписи единиц уже есть в [`ingredientLabels.ts`](../src/features/recipes/ingredientLabels.ts:26) (`UNIT_LABELS`, [`unitLabel()`](../src/features/recipes/ingredientLabels.ts:58), [`labeledQuantity()`](../src/features/recipes/ingredientLabels.ts:108)); **дубли** — в [`OrderCard.tsx:77`](../src/features/orders/components/OrderCard.tsx:77) и [`WizardSteps.tsx:42`](../src/features/orders/components/wizard/WizardSteps.tsx:42);
- топ собирается в [`loadTops()`](../src/features/finance/store.ts:348): [`topProducts(periodOrders, limit)`](../src/features/finance/store.ts:366); период-зависимый ключ топов **не меняется**.

**Объём правки (in scope):**

- **домен (чистый, [`src/domain/units.ts`](../src/domain/units.ts:1)):** новая функция «единицы отображения» [`displayUnit()`](#31-новые-доменные-контракты) — единственная точка нормализации `г→кг`, `мл→л`, `шт→шт`. без второй таблицы пересчёта (использует существующий [`convertQuantity()`](../src/domain/units.ts:115));
- **домен (чистый, [`src/domain/finance.ts`](../src/domain/finance.ts:1)):** [`FinanceOrderItem.unit`](#31-новые-доменные-контракты) (аддитивно); форма агрегата [`TopProduct.quantities`](#31-новые-доменные-контракты) (единица → количество на изделие) с нормализацией; [`topProducts()`](../src/domain/finance.ts:484) суммирует по паре «изделие + единица отображения»;
- **сервис ([`src/features/finance/service.ts`](../src/features/finance/service.ts:1)):** [`toFinanceOrder()`](../src/features/finance/service.ts:138) пробрасывает `item.unit` из карточки заказа (новый доступ к БД не создаётся, поле уже читается);
- **чистая модель ([`financeView.ts`](../src/features/finance/financeView.ts:1)):** [`topProductRows()`](../src/features/finance/financeView.ts:828) отдаёт **несколько** строк «Продано» (по одной на единицу) + подпись единицы;
- **UI ([`TopsBlock.tsx`](../src/features/finance/components/TopsBlock.tsx:1)):** [`TopList`](../src/features/finance/components/TopsBlock.tsx:52) рендерит **список** подписей под названием, сумму оставляет одной (§6).

**Вне объёма (out of scope):**

- **изменение формул** выручки/прибыли/налога — остаются в [`financeSummary()`](../src/domain/finance.ts:987) и [`calculateNetProfit()`](../src/domain/tax.ts:238) (инвариант модуля, [`finance.ts:8`](../src/domain/finance.ts:8); «одна формула на понятие», TASK §4 п. 7);
- **смежные правки финансов:** заголовок/чистка блоков (`EDIT-32`), экспорт (`EDIT-33`), график «Мои доходы» (`EDIT-30` — завершён), реактивность НПД (`EDIT-28` — завершена). Экран [`finance.tsx`](<../src/app/(tabs)/finance.tsx:1>) в точке монтирования топов **не трогается**;
- **изменение периода/ключа топов:** ключ [`financeTopsKey`](../src/features/finance/keys.ts:1) и период-зависимость сохраняются (§4.3);
- **изменение формата сортировки/лимита топов:** порядок по выручке и `DEFAULT_TOP_LIMIT` сохраняются;
- **`metrics` топов клиентов** ([`topClients()`](../src/domain/finance.ts:531)): разбивки по единицам нет — единицы относятся к изделиям (§2, п. 6);
- **схема БД и миграции** — не меняются (§4.4): единица позиции уже хранится в `order_items.unit`; снимки заказов неприкосновенны.

---

## 2. Ключевые решения и обоснования

1. **Форма доменного агрегата — «единица → количество» на изделие.** Строка топа [`TopProduct`](../src/domain/finance.ts:456) вместо одного `quantity: number` несёт **массив** записей [`TopProductQuantity`](#31-новые-доменные-контракты) `{ unit, quantity }`, по одной на **единицу отображения**. Изделие — **одно** (ключ группировки `productId`/имя не меняется), а «Продано» под ним — **несколько**. Это ровно соответствует требованию «не дублировать изделие, но показать до трёх записей».

2. **Нормализация живёт в [`units.ts`](../src/domain/units.ts:1) — единственная точка.** Добавляется чистая [`displayUnit(unit)`](../src/domain/units.ts:1): `g→kg`, `kg→kg`, `ml→l`, `l→l`, `pcs→pcs`. Количество в этой единице считается существующим [`convertQuantity()`](../src/domain/units.ts:115) (`convertQuantity(qty, item.unit, displayUnit(item.unit))`) — **второй таблицы коэффициентов не создаётся**. Требование «`г/кг` всегда к `кг`, `л/мл` всегда к `л`» выполняется буквально: `200 г` → `0,2 кг`, `500 мл` → `0,5 л`.

3. **Ключ группировки количества — пара «изделие + единица отображения».** Аккумулятор: `Map<productKey, { revenue, quantities: Map<Unit, number> }>`. Для каждой позиции: `revenue += lineTotalKopecks(qty, unitPrice)`; `unit = displayUnit(item.unit)`; `quantities[unit] += convertQuantity(qty, item.unit, unit) ?? 0`. Сумма выручки — **одна на изделие** по всем единицам (`revenue` не разбивается). Второй формулы денег нет — используется существующий [`lineTotalKopecks()`](../src/domain/money.ts:116).

4. **Порядок записей фиксирован: масса → объём → штуки (кг → л → шт.).** Требование «до трёх записей» подразумевает предсказуемый порядок; он задаётся доменной константой ранга единицы (`kg` = 0, `l` = 1, `pcs` = 2). Ненулевые записи идут в этом порядке; пустые (нулевое количество) **не создаются** — как «нулевые секторы» пирога [`orderedSectors()`](../src/features/finance/financeView.ts:606). Порядок изделий — прежний (по убыванию выручки, tie-break по ключу, [`finance.ts:514`](../src/domain/finance.ts:514)).

5. **Единица позиции приходит из снимка заказа — схема не меняется.** [`OrderDetailItem`](../src/data/repositories/shared.ts:91) уже несёт `unit: Unit` (снимок `order_items.unit`, [`schema.ts:646`](../src/data/schema.ts:646)); сервис [`toFinanceOrder()`](../src/features/finance/service.ts:138) просто добавляет `unit: item.unit` в маппинг `items`. Никаких миграций/backfill: снимки прошлых заказов уже содержат единицу; старые заказы показываются корректно без пересчёта данных.

6. **Топы клиентов не меняются.** Единицы — свойство изделий, не клиентов. [`TopClient`](../src/domain/finance.ts:467) и [`topClientRows()`](../src/features/finance/financeView.ts:838) остаются как есть; их `subtitle` — `ordersCountLabel()` (§3.3 — совместимый путь подписи).

7. **Подпись единицы — не дублировать таблицу слов.** Формат строки «Продано: 1,5 кг» строится в чистой модели [`topProductRows()`](../src/features/finance/financeView.ts:828). Существующий [`UNIT_LABELS`](../src/features/recipes/ingredientLabels.ts:26) живёт в `features/recipes` и импортировать его в `features/finance` — кросс-фичевая зависимость. Решение (§5, п. 3): подписи единиц для топа формируются локальной константой рядом с [`formatQuantityView()`](../src/features/finance/financeView.ts:165) — по прецеденту уже существующих локальных копий ([`OrderCard.tsx:77`](../src/features/orders/components/OrderCard.tsx:77), [`WizardSteps.tsx:42`](../src/features/orders/components/wizard/WizardSteps.tsx:42)); **числовая** нормализация при этом **не дублируется** — она целиком в [`units.ts`](../src/domain/units.ts:1). Правка не поднимает общий реестр подписей (вне объёма).

**Поток данных (топ изделий с единицами).**

```mermaid
flowchart LR
    A[order_items.unit снимок] --> B[OrderDetailItem.unit]
    B --> C[toFinanceOrder проброс unit]
    C --> D[FinanceOrderItem.unit]
    D --> E[topProducts агрегат по изделие + displayUnit]
    E --> F[displayUnit g к kg ml к l pcs к pcs]
    E --> G[TopProduct.quantities массив единица количество]
    G --> H[topProductRows несколько строк Продано]
    H --> I[TopsBlock TopList список подписей]
```

---

## 3. Контракты: домен (чистый)

### 3.1. Новые доменные контракты

**`src/domain/units.ts`** — «единица отображения» (единственная точка нормализации):

```ts
/**
 * Единица отображения для величины: массу показываем в кг, объём — в л,
 * штуки — в шт. Это НЕ базовая единица хранения (г/мл/шт.): хранение и цена
 * остаются в базовых единицах (см. заголовок модуля), меняется только показ.
 * Пересчёт в неё — через существующий convertQuantity(value, unit, displayUnit(unit)),
 * второй таблицы коэффициентов не создаётся.
 */
export function displayUnit(unit: Unit): Unit;
// g -> kg, kg -> kg, ml -> l, l -> l, pcs -> pcs
```

**`src/domain/finance.ts`** — единица позиции и форма агрегата:

```ts
/** Позиция заказа в объёме, нужном топикам. */
export interface FinanceOrderItem {
  productId: string | null;
  name: string;
  qty: number;
  unitPrice: Kopecks;
  /** НОВОЕ (EDIT-31): единица позиции — снимок order_items.unit. */
  unit: Unit;
}

/** Одна единица продажи изделия: нормализованная единица и её количество. */
export interface TopProductQuantity {
  /** Единица отображения: kg (масса), l (объём) или pcs (штуки). */
  unit: Unit;
  /** Продано в этой единице за период (дробное для веса/объёма). */
  quantity: number;
}

/** Строка топа изделий. */
export interface TopProduct {
  productId: string | null;
  name: string;
  /** Выручка изделия за период, копейки — ОДНА на изделие, по всем единицам. */
  revenue: Kopecks;
  /** Продано по единицам: до трёх записей в порядке kg, l, pcs; пустые опущены. */
  quantities: readonly TopProductQuantity[];
}

/** Порядок единиц отображения в строке топа: масса -> объём -> штуки. */
export const TOP_QUANTITY_UNIT_ORDER: readonly Unit[]; // ['kg', 'l', 'pcs']
```

Сигнатура [`topProducts()`](../src/domain/finance.ts:484) **не меняется** (`orders`, `limit`); меняется только форма результата (`quantities` вместо `quantity`) и накопление.

### 3.2. Правила агрегации (домен)

- Отменённые заказы исключаются прежним [`isFinanceCountedOrder()`](../src/domain/finance.ts:258) — правило фактических финансов не пересматривается.
- Ключ группировки изделия — `item.productId ?? \`name:${item.name}\`` (без изменений).
- Для каждой позиции: `revenue += lineTotalKopecks(qty, unitPrice)`; `u = displayUnit(item.unit)`; `quantities[u] += convertQuantity(qty, item.unit, u) ?? 0`.
- Записи `quantities` — в порядке [`TOP_QUANTITY_UNIT_ORDER`](#31-новые-доменные-контракты); записи с нулевым количеством **опускаются**. Если у изделия нет ни одной позиции с ненулевым количеством — массив пуст (строка показывается без «Продано»).
- Сортировка изделий и лимит — без изменений ([`finance.ts:513-521`](../src/domain/finance.ts:513)).

### 3.3. Совместимость подписи строки

Чистая модель строки топа расширяется так, чтобы вместить **несколько** подписей, не ломая топ клиентов:

```ts
/** Строка топа: название, список подписей и сумма. */
export interface TopRow {
  key: string;
  title: string;
  /** Подписи под названием: у изделий — до трёх «Продано: …», у клиентов — одна. */
  details: readonly string[];
  /** Сумма строки, копейки (у изделий — общая по всем единицам). */
  value: Kopecks;
}
```

Прежнее поле `subtitle: string` заменяется на `details: readonly string[]`. Для клиентов [`topClientRows()`](../src/features/finance/financeView.ts:838) отдаёт `details: [ordersCountLabel(client.ordersCount)]` — визуально одна подпись, как раньше.

---

## 4. Контракты: сервис, репозиторий, схема

### 4.1. Сервис ([`src/features/finance/service.ts`](../src/features/finance/service.ts:1))

В [`toFinanceOrder()`](../src/features/finance/service.ts:138) в маппинг `items` добавляется поле единицы:

```ts
items: detail.items.map((item) => ({
  productId: item.productId,
  name: item.name,
  qty: item.qty,
  unitPrice: item.unitPrice,
  unit: item.unit, // НОВОЕ (EDIT-31)
})),
```

Единица уже прочитана в карточке заказа — **второго доступа к БД нет**, число запросов не растёт ([`readFinanceInputs()`](../src/features/finance/service.ts:344) не меняется).

### 4.2. Репозиторий

Правок нет: [`OrderDetailItem.unit`](../src/data/repositories/shared.ts:91) и выборка позиций уже возвращают единицу ([`shared.ts:519-520`](../src/data/repositories/shared.ts:519)).

### 4.3. Ключи и стор

Правок нет: [`loadTops()`](../src/features/finance/store.ts:348), [`financeTopsKey`](../src/features/finance/keys.ts:1) и период-зависимость сохраняются. Изменение формы `TopProduct`/`TopRow` — внутреннее для домена и модели; инвалидация ([`invalidate()`](../src/features/finance/store.ts:398)) не меняется.

### 4.4. Схема и миграции

**Не меняются.** Единица позиции хранится в [`order_items.unit`](../src/data/schema.ts:646) как снимок; миграций и backfill нет (прецедент `EDIT-26` §2 решение 6: снимки заказов неприкосновенны). Снимок `unit_cost` и `unit_price` тоже не трогаются.

---

## 5. Изменения UI

### 5.1. Чистая модель строк ([`financeView.ts`](../src/features/finance/financeView.ts:1))

[`topProductRows()`](../src/features/finance/financeView.ts:828) собирает `details` из `quantities`:

```ts
export function topProductRows(products: readonly TopProduct[]): TopRow[] {
  return products.map((product) => ({
    key: product.productId ?? `name:${product.name}`,
    title: product.name.trim() === '' ? 'Без названия' : product.name,
    details:
      product.quantities.length === 0
        ? []
        : product.quantities.map(
            (q) => `Продано: ${formatQuantityView(q.quantity)} ${quantityUnitLabel(q.unit)}`,
          ),
    value: product.revenue,
  }));
}
```

- [`formatQuantityView()`](../src/features/finance/financeView.ts:165) — прежний формат числа («1,5», «0,2»).
- Новая локальная [`quantityUnitLabel(unit)`](../src/features/finance/financeView.ts:1) — подпись единицы отображения: `kg → 'кг'`, `l → 'л'`, `pcs → 'шт.'` (см. §2, п. 7).
- [`topClientRows()`](../src/features/finance/financeView.ts:838) отдаёт `details: [ordersCountLabel(client.ordersCount)]`.

### 5.2. Блок топов ([`TopsBlock.tsx`](../src/features/finance/components/TopsBlock.tsx:1))

[`TopList`](../src/features/finance/components/TopsBlock.tsx:52) в блоке [`info`](../src/features/finance/components/TopsBlock.tsx:84) рендерит **список** строк подписи вместо одной:

```tsx
<View style={styles.info}>
  <Text style={styles.name}>{row.title}</Text>
  {row.details.map((line, i) => (
    <Text key={i} style={styles.subtitle}>
      {line}
    </Text>
  ))}
</View>
```

- Сумма справа — прежний [`MoneyText`](../src/ui/MoneyText.tsx:1) ([`TopsBlock.tsx:88`](../src/features/finance/components/TopsBlock.tsx:88)); у изделия она **одна общая** по всем единицам.
- Стиль `subtitle` ([`TopsBlock.tsx:117`](../src/features/finance/components/TopsBlock.tsx:117)) сохраняется; строки идут вплотную (шаг `2` из `info`, [`TopsBlock.tsx:115`](../src/features/finance/components/TopsBlock.tsx:115)) — читаются как блок «Продано».
- Пустые топы — [`EmptyState`](../src/ui/EmptyState.tsx:1) без изменений ([`TopsBlock.tsx:71`](../src/features/finance/components/TopsBlock.tsx:71)).
- UI на runtime-теме [`EDIT-8`](EDIT-8-THEME.md:1); прямых импортов `palette` нет.

---

## 6. Список тестов

**Домен — единицы ([`src/domain/__tests__/units.test.ts`](../src/domain/__tests__/units.test.ts:1)):**

- `displayUnit`: `g→kg`, `kg→kg`, `ml→l`, `l→l`, `pcs→pcs`;
- связка с [`convertQuantity()`](../src/domain/units.ts:115): `convertQuantity(200,'g',displayUnit('g')) === 0.2`; `convertQuantity(500,'ml',displayUnit('ml')) === 0.5`; `convertQuantity(3,'pcs',displayUnit('pcs')) === 3`.

**Домен — агрегат ([`src/domain/__tests__/finance.test.ts`](../src/domain/__tests__/finance.test.ts:1), describe `topProducts`):**

- **обновить** существующие проверки под форму `quantities` (было `quantity: 2` → стало `quantities: [{ unit:'pcs', quantity:2 }]`);
- **одна единица**: изделие продано в `кг` — одна запись `{ kg, quantity }`;
- **нормализация `г→кг`**: `500 г` + `500 г` → `{ unit:'kg', quantity:1 }`;
- **нормализация `мл→л`**: `500 мл` + `500 мл` → `{ unit:'l', quantity:1 }`;
- **смешанные единицы `кг` и `шт`**: изделие **не дублируется** (одна строка), `quantities` — две записи;
- **три единицы** (`кг`, `л`, `шт`): три записи в порядке `kg → l → pcs`;
- **одна сумма**: `revenue` строки равен сумме `lineTotalKopecks` всех позиций всех единиц (инвариант «общая сумма»);
- **пустые записи опускаются**: позиция с нулевым `qty` не создаёт запись; изделие без позиций — `quantities: []`;
- **отменённый заказ**: прежнее правило сохраняется ([`finance.test.ts:1245`](../src/domain/__tests__/finance.test.ts:1245)).

**Сервис ([`src/features/finance/__tests__/service.test.ts`](../src/features/finance/__tests__/service.test.ts:1)):**

- `toFinanceOrder`/`readFinanceInputs` пробрасывают `unit` из `OrderDetailItem` в `FinanceOrderItem`.

**Чистая модель ([`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1)):**

- `topProductRows`: изделие с двумя единицами даёт **две** строки `details` («Продано: 1,5 кг», «Продано: 3 шт.»);
- `topProductRows`: `details` пуст, если `quantities` пуст;
- `topClientRows`: `details` содержит одну строку `ordersCountLabel`;
- `quantityUnitLabel`: `kg→'кг'`, `l→'л'`, `pcs→'шт.'`;
- **обновить** прежние проверки, читавшие `subtitle` (заменено на `details`).

---

## 7. Открытые вопросы (закрыты)

| Вопрос (§7 [`TASK-UI-REVAMP-3`](TASK-UI-REVAMP-3.md:369), §5 EDIT-31) | Ответ |
| --- | --- |
| Форма доменного агрегата (единица → количество на изделие) | [`TopProduct.quantities: TopProductQuantity[]`](#31-новые-доменные-контракты) — массив `{ unit, quantity }`; ключ группировки количества — пара «изделие + [`displayUnit()`](../src/domain/units.ts:1)» (§2, пп. 1, 3) |
| Нормализация через [`units.ts`](../src/domain/units.ts:1) | Единственная точка — новая чистая [`displayUnit()`](../src/domain/units.ts:1) (`g→kg`, `ml→l`, `pcs→pcs`) + существующий [`convertQuantity()`](../src/domain/units.ts:115); второй таблицы коэффициентов нет (§2, п. 2) |
| Как показывать несколько «Продано» в строке топа | [`topProductRows()`](../src/features/finance/financeView.ts:828) отдаёт `details: string[]` (до трёх «Продано: …»); [`TopList`](../src/features/finance/components/TopsBlock.tsx:52) рендерит список подписей под названием (§5) |
| Как считается общая сумма на изделие | `revenue` накапливается по всем позициям всех единиц единственной формулой [`lineTotalKopecks()`](../src/domain/money.ts:116); **одна** на изделие, справа в строке (§2, п. 3) |

---

## 8. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграционные тесты **не требуются** — схема и миграции не меняются (§4.4). Для правки, видимой на экране, действует **визуальный гейт** (Правило 8, [`UI-REVAMP.md:15`](UI-REVAMP.md:15)): реализация останавливается до прогона проверок и демонстрируется в Expo Go.

---

## 9. Критерии приёмки

- [ ] Под количеством в топе изделий показывается **единица измерения** («Продано: 1,5 кг», «Продано: 3 шт.»).
- [ ] Одно изделие, проданное в разных единицах, показано **один раз** (без дублирования строки).
- [ ] Масса нормализована к **кг** (`г` приведены), объём — к **л** (`мл` приведены), штуки — **шт.**
- [ ] Под изделием — **до трёх** записей «Продано» (масса, объём, штуки) в порядке `кг → л → шт.`; пустые опущены.
- [ ] Сумма на изделие — **одна общая** по всем единицам, равна сумме строк позиций всех заказов периода.
- [ ] Топы клиентов не изменились визуально; пустые топы показывают прежний `EmptyState`.
- [ ] Схема БД, миграции, ключи кэша, формулы и период топов **не менялись**.
- [ ] Зелёные `npx tsc --noEmit`, `npx expo lint`, `npm test`; визуальный гейт (Правило 8) пройден заказчиком.

---

## 10. Роли и порядок цикла

1. **Code** (домен/сервис): [`displayUnit()`](../src/domain/units.ts:1) в [`units.ts`](../src/domain/units.ts:1); `unit` в [`FinanceOrderItem`](../src/domain/finance.ts:169) и проброс в [`toFinanceOrder()`](../src/features/finance/service.ts:138); форма [`TopProduct.quantities`](../src/domain/finance.ts:456) и агрегат в [`topProducts()`](../src/domain/finance.ts:484); обновление домен/сервис-тестов.
2. **Сode ui** (визуальный слой): `details` в [`TopRow`](../src/features/finance/financeView.ts:820) и [`topProductRows()`](../src/features/finance/financeView.ts:828)/[`topClientRows()`](../src/features/finance/financeView.ts:838); список подписей в [`TopList`](../src/features/finance/components/TopsBlock.tsx:52); обновление financeView-тестов.
3. **Визуальный гейт** (Правило 8): демонстрация в Expo Go; при корректировках цикл повторяется.
4. **Проверки** (§8) и фиксация результата Git Agent.

**Вне объёма смежные правки:** `EDIT-30` (завершён), `EDIT-32` (заголовок «Финансы» и чистка блоков), `EDIT-33` (экспорт), `EDIT-28` (реактивность — завершена). Спецификация не переоткрывает их решения.

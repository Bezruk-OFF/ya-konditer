# Правка №8. Круговая диаграмма разложения

> Спецификация правки №8 реестра [UI-REVAMP](UI-REVAMP.md:31) (строка пакета №8, `EDIT-13`). ФИНАЛЬНАЯ в пакете. Развивает блок «Прибыль» [этапа 5 «Финансы»](STAGE-5-FINANCE.md) и продолжает задел совместимости, заложенный правкой №7 ([`EDIT-12`](EDIT-12-REVENUE-PROFIT-CHART.md:126), §3.3 «единый источник данных»). Ниже — границы, контракты, решения и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-23. Связанный код: [`src/domain/finance.ts:800`](src/domain/finance.ts:800) (`financeSummary`), [`src/domain/finance.ts:748`](src/domain/finance.ts:748) (`ExpenseSummary`), [`src/domain/finance.ts:224`](src/domain/finance.ts:224) (`ExpenseLike`), [`src/domain/tax.ts:215`](src/domain/tax.ts:215) (`ProfitBreakdown`), [`src/domain/tax.ts:238`](src/domain/tax.ts:238) (`calculateNetProfit`), [`src/features/finance/service.ts:183`](src/features/finance/service.ts:183) (`assembleInputs`), [`src/features/finance/hooks.ts:64`](src/features/finance/hooks.ts:64) (`useFinanceSummary`), [`src/features/finance/financeView.ts:520`](src/features/finance/financeView.ts:520) (`profitLines`), [`src/features/finance/components/RevenueChart.tsx:114`](src/features/finance/components/RevenueChart.tsx:114) (пустой ряд), [`src/app/(tabs)/finance.tsx:104`](src/app/(tabs)/finance.tsx:104) (сводка экрана), [`src/data/repositories/expenses.ts:48`](src/data/repositories/expenses.ts:48) (`ExpenseView.orderId`), [`package.json:58`](package.json:58) (`react-native-gifted-charts`).

> **Библиотека (проверено по коду, правка только использует её).** Установлена `react-native-gifted-charts@1.4.83` ([`package.json:58`](package.json:58), установленная версия — [`node_modules/react-native-gifted-charts/package.json:3`](node_modules/react-native-gifted-charts/package.json:3)). `PieChart` экспортируется как React-компонент с пропсами `PieChartPropsType` ([`node_modules/react-native-gifted-charts/src/PieChart/index.tsx:8`](node_modules/react-native-gifted-charts/src/PieChart/index.tsx:8)); пропсы подтверждены в типах: `data: pieDataItem[]` ([`node_modules/gifted-charts-core/dist/PieChart/types.d.ts:23`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:23)), `donut` ([`…/PieChart/types.d.ts:8`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:8)), `showText` ([`…/PieChart/types.d.ts:25`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:25)), `labelsPosition` ([`…/PieChart/types.d.ts:49`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:49)); элемент данных `pieDataItem` содержит `value: number`, `color?`, `text?`, `labelPosition?: 'onBorder' | 'outward' | 'inward' | 'mid'` ([`…/PieChart/types.d.ts:82`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:82), [`…/PieChart/types.d.ts:102`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:102)). Новых пакетов не вводим.

> **Не переоткрывает завершённые циклы.** Правки EDIT-6…EDIT-12 завершены и закоммичены ([`UI-REVAMP.md:24`](UI-REVAMP.md:24)); их решения не пересматриваются. Учтены две данности: EDIT-8 ввёл runtime-тему (`useTheme`/`useThemedStyles`) — **любой новый UI строится только на ней**; EDIT-12 заложил **общий источник данных `financeSummary`** — пирог обязан переиспользовать его, а не собирать финансы заново (вторая формула прямо запрещена, [`src/domain/finance.ts:8`](src/domain/finance.ts:8)).

> **Формат ссылок.** Все ссылки на код даны в виде `путь/файл.tsx:строка` (отображаемый текст = адрес).

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает раздел «Финансы» за выбранный период и видит **круговую диаграмму разложения**: из чего сложилась выручка периода — себестоимость изделий, затраты заказов, общие расходы, налог, чистая прибыль и **не оплачено**. Одним взглядом понятно, сколько «съела» себестоимость, сколько — расходы, что осталось на руки и сколько денег ещё не пришло. Диаграмма строится **от выручки** (`revenue.total`) и **сходится**: `total = cost + expenses + tax + netProfit + due`.

**Текущее состояние (проверено по коду):**

- единственный источник финансов — [`financeSummary(input)`](src/domain/finance.ts:800); он уже отдаёт полное разложение: `revenue` (`total`, `paid`, `due` — [`src/domain/finance.ts:257`](src/domain/finance.ts:257)), `expenses` (`total`, `byCategory` — [`src/domain/finance.ts:748`](src/domain/finance.ts:748)), `tax` (`tax` — [`src/domain/tax.ts:155`](src/domain/tax.ts:155)) и `profit` (`paid`, `cost`, `expenses`, `tax`, `netProfit`, `marginPercent` — [`src/domain/tax.ts:215`](src/domain/tax.ts:215)). Вторая формула прибыли/налога запрещена ([`src/domain/finance.ts:8`](src/domain/finance.ts:8));
- **чего не хватает для набора секторов:** расходы приходят **одной суммой** (`expenses.total`, [`src/domain/finance.ts:804`](src/domain/finance.ts:804)) — тип [`ExpenseLike`](src/domain/finance.ts:224) не несёт признака привязки к заказу, поэтому «Затраты заказов» и «Общие расходы» из сводки сейчас **не разделить**. Признак есть только в модели чтения [`ExpenseView.orderId`](src/data/repositories/expenses.ts:48), но [`assembleInputs`](src/features/finance/service.ts:183) его **не передаёт** в домен ([`src/features/finance/service.ts:221`](src/features/finance/service.ts:221));
- провайдер данных на экране уже смонтирован: [`useFinanceSummary(period, basis)`](src/app/(tabs)/finance.tsx:104) читает сводку за выбранный период и базу выручки — **пирог сможет обойтись этим же результатом без нового чтения**;
- **отсутствуют:** тип сектора, чистая функция разложения, компонент `PieChart` и его место на экране.

**Объём правки (in scope):**

- **аддитивное** расширение домена: признак привязки расхода к заказу и разделение расходов на «затраты заказов» / «общие» внутри сводки (§3.2);
- чистая доменная функция формирования секторов `revenueBreakdown(summary)` с **проверкой сходимости** (§3.1, §3.3);
- чистая модель представления (секторы → данные `PieChart` + строки легенды) в [`src/features/finance/financeView.ts`](src/features/finance/financeView.ts:1) (§4.1);
- презентационный компонент [`src/features/finance/components/BreakdownPie.tsx`](src/features/finance/components/BreakdownPie.tsx) на runtime-теме (§4.2) и его подключение на экране ([`src/app/(tabs)/finance.tsx:232`](src/app/(tabs)/finance.tsx:232)) (§4.3);
- явная отрисовка **отрицательной прибыли** и **переплаты** (отрицательный «Не оплачено») (§3.3, §4.2);
- явное поведение **пустого периода** (§4.4).

**Вне объёма (out of scope):**

- правка существующего [`RevenueChart`](src/features/finance/components/RevenueChart.tsx:41) и переключателя «Выручка / Прибыль» — не входят (остаются как есть);
- **месячный** пирог или пирог по одному месяцу: диаграмма строится по агрегату **выбранного периода** (как сводка), а не по месяцам EDIT-12;
- изменение формул прибыли, налога, выручки или базы отбора: формула остаётся ровно одна — [`calculateNetProfit()`](src/domain/tax.ts:238) через [`financeSummary()`](src/domain/finance.ts:800);
- правка блоков «Сводка» ([`SummaryBlock`](src/features/finance/components/SummaryBlock.tsx:24)), «Налог и прибыль» ([`ProfitBlock`](src/features/finance/components/ProfitBlock.tsx:29)), «Расходы» ([`ExpensesBlock`](src/features/finance/components/ExpensesBlock.tsx:1)), «Топы», «Экспорт» — не входят;
- изменение настроек/схемы/миграции (§3.5).

**Границы итераций не переоткрываются.** Завершённые этапы 1–6 и правки EDIT-6…EDIT-12 сохраняются: правка поставляется отдельным документом, их отметки остаются историческим следствием.

---

## 2. Ключевые решения и обоснования

1. **Единственный источник — `financeSummary()`.** Секторы формируются **только** из готовой сводки [`FinanceSummary`](src/domain/finance.ts:772), которую на экране уже читает [`useFinanceSummary()`](src/features/finance/hooks.ts:64). Второй формулы нет: `netProfit` приходит из [`calculateNetProfit()`](src/domain/tax.ts:238), налог — из [`calculateTax()`](src/domain/tax.ts:155), выручка — из [`summarizeRevenue()`](src/domain/finance.ts:304) (все — внутри сводки, [`src/domain/finance.ts:800`](src/domain/finance.ts:800)). UI не считает ни одной суммы.

2. **Новое чтение данных не создаётся.** Экран уже держит `summary` ([`src/app/(tabs)/finance.tsx:118`](src/app/(tabs)/finance.tsx:118)); пирог переиспользует его. Это продолжает инвариант EDIT-12: «оба ряда считаются из одного чтения» ([`EDIT-12`](EDIT-12-REVENUE-PROFIT-CHART.md:56)).

3. **Разделение расходов делается в домене, а не на экране.** Чтобы сектора «Затраты заказов» и «Общие расходы» в сумме давали ровно `expenses.total` (и сходимость не ломалась), признак привязки должен пройти **тот же** отбор, что и сумма расходов в [`assembleInputs`](src/features/finance/service.ts:183) (включая отсев расходов отменённых заказов, [`src/features/finance/service.ts:214`](src/features/finance/service.ts:214)). Поэтому [`ExpenseLike`](src/domain/finance.ts:224) получает **необязательное** поле `orderId`, а [`ExpenseSummary`](src/domain/finance.ts:748) — аддитивные поля `orderLinked` и `general` (§3.2). Пересборка расходов на экране (через [`orderLinkedTotal`](src/features/finance/financeView.ts:445)/[`generalExpenses`](src/features/finance/financeView.ts:440)) **не используется**: [`useGeneralExpenses`](src/features/finance/useGeneralExpenses.ts:42) отдаёт только строки `orderId === null` ([`src/features/finance/useGeneralExpenses.ts:63`](src/features/finance/useGeneralExpenses.ts:63)) и не применяет отсев отменённых заказов — итог разошёлся бы со сводкой.

4. **База пирога — выручка `revenue.total`, а не `paid`.** Разложение отвечает на вопрос «из чего состоит выручка периода», поэтому 100% круга — это [`revenue.total`](src/domain/finance.ts:263), а «не оплачено» — отдельный сектор (требование правки). Сектор «не оплачено» берётся как **балансирующий остаток** `total − paid` (§3.3): он совпадает с [`revenue.due`](src/domain/finance.ts:267) в нормальном случае `paid ≤ total` и становится отрицательным при **переплате** — тогда сходимость сохраняется, а переплата показывается явно (§3.3, §4.2). Это «точка решения» для ревью (§8, п. 1).

5. **Налог в секторе — тот же налог, что вычтен из прибыли.** Сектор «Налог» = `profit.tax` ([`src/domain/tax.ts:218`](src/domain/tax.ts:218)), то есть налог, реально уменьшивший прибыль: при `tax_in_net_profit = false` он равен нулю ([`src/domain/finance.ts:814`](src/domain/finance.ts:814)), как и в существующем блоке прибыли ([`src/features/finance/financeView.ts:546`](src/features/finance/financeView.ts:546)). Справочный `tax.tax` показывается в блоке «Налог НПД» и **не** становится сектором, иначе сумма разошлась бы с прибылью.

6. **Отрицательная прибыль не прячется.** Месяц/период-убыток даёт `profit.netProfit < 0`. Сектор прибыли показывается **по модулю** площади, но **со знаком** в подписи и особым тоном `danger`; в модели хранятся оба значения — знаковое (`value`) и площадное (`magnitude`) (§3.1, §3.3). Это прямое продолжение правила EDIT-12 «убыток — информация, а не ошибка» ([`src/domain/tax.ts:233`](src/domain/tax.ts:233), [`EDIT-12`](EDIT-12-REVENUE-PROFIT-CHART.md:58)).

7. **Сходимость гарантируется конструкцией и проверяется тестом.** Сумма знаковых значений секторов равна `total` **по построению** (§3.3, доказательство), а не «на глаз». Функция возвращает флаг `isBalanced`; юнит-тест сверяет сумму с `total` на всех ветках (обычный период, убыток, переплата, выключенный налог).

8. **UI строится на runtime-теме EDIT-8.** Компонент использует [`useTheme`](src/ui/ThemeProvider.tsx:1)/[`useThemedStyles`](src/ui/useThemedStyles.ts:1) и примитивы [`src/ui/`](src/ui/), без прямых импортов `palette`; цвета секторов — из runtime-палитры, тон убытка/переплаты — `danger` (как в [`RevenueChart.tsx:142`](src/features/finance/components/RevenueChart.tsx:142)).

9. **Миграция не требуется.** Признак привязки расхода к заказу уже существует в схеме (`expenses.order_id`, [`src/data/repositories/expenses.ts:48`](src/data/repositories/expenses.ts:48)); новые поля — это поля **входа/выхода домена в памяти**, а не колонки БД (§3.5).

---

## 3. Контракты: домен / репозиторий / схема / миграция

### 3.1. Доменный разбор на секторы

Живёт в [`src/domain/finance.ts`](src/domain/finance.ts:1) рядом с [`financeSummary()`](src/domain/finance.ts:800) (у разложения есть поведение, а правило `domain → data` не разворачивается). Модуль остаётся чистым: ни React, ни базы.

```ts
/** Сектор разложения выручки. */
export type RevenueSectorKind =
  | 'cost'            // Себестоимость изделий
  | 'orderExpenses'   // Затраты заказов
  | 'generalExpenses' // Общие расходы
  | 'tax'             // Налог (тот, что вычтен из прибыли)
  | 'netProfit'       // Чистая прибыль (может быть < 0)
  | 'due';            // Не оплачено (может быть < 0 — переплата)

/** Сектор разложения: знаковое значение и площадная величина. */
export interface RevenueSector {
  kind: RevenueSectorKind;
  label: string;
  /** Копейки со знаком; сумма по всем секторам равна total (инвариант §3.3). */
  value: Kopecks;
  /** Модуль значения — площадь сектора на круге (диаграмма не знает про минус). */
  magnitude: Kopecks;
  /** Признак отрицательного сектора (убыток или переплата) — для тона и подписи. */
  isNegative: boolean;
}

/** Разложение выручки периода на секторы. */
export interface RevenueBreakdown {
  /** База пирога — выручка периода `revenue.total`. */
  total: Kopecks;
  /** Секторы в детерминированном порядке: cost, orderExpenses, generalExpenses, tax, netProfit, due. */
  sectors: RevenueSector[];
  /** Сходимость: сумма знаковых значений секторов равна total. */
  isBalanced: boolean;
  /** Период закрыт в убыток: netProfit < 0. */
  hasLoss: boolean;
  /** Переплата: total − paid < 0 (аванс больше выручки периода). */
  isOverpaid: boolean;
}

/**
 * Разложение выручки периода на секторы из готовой сводки.
 * Ни одна финансовая формула не повторяется: значения берутся из financeSummary().
 */
export function revenueBreakdown(summary: FinanceSummary): RevenueBreakdown;
```

Соответствие секторов полям сводки (единственная точка правды — [`FinanceSummary`](src/domain/finance.ts:772)):

| Сектор | `kind` | Источник в сводке | Ссылка |
|---|---|---|---|
| Себестоимость изделий | `cost` | `summary.profit.cost` | [`src/domain/tax.ts:216`](src/domain/tax.ts:216) |
| Затраты заказов | `orderExpenses` | `summary.expenses.orderLinked` (новое, §3.2) | [`src/domain/finance.ts:748`](src/domain/finance.ts:748) |
| Общие расходы | `generalExpenses` | `summary.expenses.general` (новое, §3.2) | [`src/domain/finance.ts:748`](src/domain/finance.ts:748) |
| Налог | `tax` | `summary.profit.tax` | [`src/domain/tax.ts:218`](src/domain/tax.ts:218) |
| Чистая прибыль | `netProfit` | `summary.profit.netProfit` (может быть < 0) | [`src/domain/tax.ts:221`](src/domain/tax.ts:221) |
| Не оплачено | `due` | `summary.revenue.total − summary.revenue.paid` (балансирующий остаток) | [`src/domain/finance.ts:263`](src/domain/finance.ts:263) |

Правила реализации:

- порядок секторов фиксирован (см. `RevenueBreakdown.sectors`) — легенда и круг стабильны между рендерами;
- `magnitude = Math.abs(value)`; `isNegative = value < 0`;
- `hasLoss = summary.profit.netProfit < 0`; `isOverpaid = total − paid < 0`;
- ни одного обращения к базе: функция принимает уже посчитанную сводку.

### 3.2. Аддитивное расширение расходов (признак привязки к заказу)

Чтобы отделить «Затраты заказов» от «Общих расходов», домену нужен признак ссылки на заказ:

```ts
/** Расход в объёме, нужном сводке. */
export interface ExpenseLike {
  category: ExpenseCategory;
  amount: Kopecks;
  /** Заказ, на который списан расход; отсутствует/`null` — общий расход периода. */
  orderId?: string | null; // НОВОЕ (EDIT-13), необязательное — аддитивно
}

/** Расходы периода в сводке. */
export interface ExpenseSummary {
  total: Kopecks;
  byCategory: Record<ExpenseCategory, Kopecks>;
  /** НОВОЕ (EDIT-13): затраты заказов (расходы со ссылкой на неотменённый заказ). */
  orderLinked: Kopecks;
  /** НОВОЕ (EDIT-13): общие расходы периода (без ссылки на заказ). */
  general: Kopecks;
}
```

Изменения:

1. [`ExpenseLike`](src/domain/finance.ts:224) получает **необязательное** `orderId` — существующие производители без поля остаются валидны;
2. [`financeSummary()`](src/domain/finance.ts:800) дополнительно считает `orderLinked`/`general` из `input.expenses` **той же** коллекцией, что и `expenses.total` ([`src/domain/finance.ts:803`](src/domain/finance.ts:803)), поэтому `orderLinked + general === total` по построению;
3. [`assembleInputs`](src/features/finance/service.ts:183) при отображении расходов прокидывает `orderId` ([`src/features/finance/service.ts:221`](src/features/finance/service.ts:221)); признак проходит существующий отсев расходов отменённых заказов ([`src/features/finance/service.ts:214`](src/features/finance/service.ts:214)), поэтому разбиение согласовано с итогом;
4. [`expensesByCategory`](src/domain/finance.ts:391) и [`totalExpenses`](src/domain/finance.ts:410) **не меняются**.

Правило классификации: `orderId` пустой/`null` → `general`; непустой → `orderLinked`. Дополнительная арифметика не вводится.

### 3.3. Инвариант сходимости и отрицательные секторы

**Утверждение.** `total = cost + orderLinked + general + tax + netProfit + due`.

**Доказательство (по построению).** В сводке `netProfit = paid − cost − expenses − tax`, где `expenses = orderLinked + general` ([`src/domain/finance.ts:808`](src/domain/finance.ts:808), [`src/domain/tax.ts:243`](src/domain/tax.ts:243)). Сектор `due` определён как `total − paid`. Тогда:

```
cost + orderLinked + general + tax + netProfit + due
  = cost + expenses + tax + (paid − cost − expenses − tax) + (total − paid)
  = total
```

Сходимость держится **при любых знаках** `netProfit` и `due`; поэтому `isBalanced === true` всегда, и это подтверждается тестом (§5).

**Нормальный случай.** При `paid ≤ total` балансирующий остаток `total − paid` **совпадает** с доменным [`revenue.due`](src/domain/finance.ts:267) (`Math.max(0, total − paid)`, [`src/domain/finance.ts:349`](src/domain/finance.ts:349)) — сектор «Не оплачено» равен остатку к получению.

**Переплата (аванс больше выручки периода).** Домен зажимает остаток нуля (`due`), но `netProfit` считается от фактического `paid`. Если взять `due = revenue.due = 0`, сумма секторов превысит `total` на величину переплаты. Поэтому сектор «Не оплачено» берётся как **балансирующий остаток** `total − paid` и при `paid > total` становится **отрицательным**; модель ставит `isOverpaid = true`, а легенда/подпись показывают «Переплата N ₽» (§4.2). Сходимость не ломается (см. доказательство).

**Отрисовка отрицательного сектора.** Круг не умеет отрицательную площадь, поэтому:

- площадь сектора = `magnitude = |value|` (для `PieChart` передаём именно `magnitude`);
- знак и смысл («Убыток» / «Переплата») выносятся в **подпись и легенду**: `value` печатается со знаком через [`formatKopecks`](src/domain/money.ts:85);
- отрицательный сектор получает тон `danger` (как убыточный столбец в [`RevenueChart.tsx:142`](src/features/finance/components/RevenueChart.tsx:142));
- под кругом показывается **строка сверки**: «Сумма сходится: … = выручка» со знаковыми значениями — она и есть явная репрезентация инварианта (§4.2).

```mermaid
flowchart TD
    A[financeSummary за период] --> B[cost]
    A --> C[orderLinked + general = expenses.total]
    A --> D[tax = profit.tax]
    A --> E[netProfit возможно отрицательный]
    A --> F[due = total минус paid]
    B --> G[Секторы]
    C --> G
    D --> G
    E --> G
    F --> G
    G --> H{Сумма знаковых значений равна total}
    H -->|да| I[Круг и легенда, строка сверки]
    H -->|нет| J[isBalanced false: дефект модели]
```

### 3.4. Репозиторий

Правок **нет**. Пирог читает только [`FinanceSummary`](src/domain/finance.ts:772) из [`useFinanceSummary()`](src/features/finance/hooks.ts:64); новых запросов, методов репозитория и ключей кэша не вводится. Единственное изменение слоя данных — прокидывание уже читаемого поля `orderId` в [`assembleInputs`](src/features/finance/service.ts:183) (без нового SQL).

### 3.5. Схема / миграция

**Миграция НЕ требуется.** Обоснование:

- признак привязки расхода уже существует в схеме ([`expenses.order_id`](src/data/repositories/expenses.ts:48)); новых колонок/таблиц/индексов нет;
- `orderId` в [`ExpenseLike`](src/domain/finance.ts:224), `orderLinked`/`general` в [`ExpenseSummary`](src/domain/finance.ts:748) — поля **домена в памяти**, а не БД;
- новых ключей настроек не добавляется; схема [`settings`](src/data/settings.ts:46) не меняется.

Следствие: `bundle.generated.ts` не пересобирается, миграционные тесты не создаются ([`src/data/__tests__/migrations.test.ts:1`](src/data/__tests__/migrations.test.ts:1)); существующие остаются зелёными как регрессия.

---

## 4. Изменения UI

### 4.1. Чистая модель представления в [`src/features/finance/financeView.ts`](src/features/finance/financeView.ts:1)

Рядом с [`revenueChartPoints()`](src/features/finance/financeView.ts:257) — модель секторов для круга и легенды:

```ts
/** Сектор для PieChart: площадь, цвет и подпись. */
export interface SectorChartItem {
  kind: RevenueSectorKind;
  /** Значение для библиотеки: модуль (круг не знает про минус). */
  value: number;
  /** Цвет из runtime-палитры; убыток и переплата — смысловой тон `danger`. */
  color: string;
  /** Подпись на секторе: короткое имя. */
  label: string;
  /** Строка легенды со знаком: «Чистая прибыль: −3 000 ₽». */
  legendLabel: string;
  accessibilityLabel: string;
}

/** Данные круга: секторы с ненулевой площадью. Нулевые секторы не рисуются. */
export function sectorChartItems(breakdown: RevenueBreakdown): SectorChartItem[];

/** Строки сверки для легенды со знаковыми значениями (сумма = total). */
export function breakdownLegendLines(breakdown: RevenueBreakdown): MoneyLine[];
```

Правила (не переопределяют домен): подписи — [`formatKopecks()`](src/domain/money.ts:85) (со знаком «−» для убытка/переплаты) и готовые ярлыки секторов из [`revenueBreakdown`](src/domain/finance.ts:800); ярлык убытка — «Убыток», переплаты — «Переплата» (§3.3); строка сверки — [`MoneyLine`](src/features/finance/financeView.ts:130) (переиспользуется [`MoneyLineRow`](src/features/finance/components/MoneyLineRow.tsx:1)); наличие данных — отдельный предикат (§4.4).

### 4.2. Компонент [`src/features/finance/components/BreakdownPie.tsx`](src/features/finance/components/BreakdownPie.tsx)

- **презентационный**: принимает готовый `RevenueBreakdown` (или строки модели) и рисует `PieChart` из [`react-native-gifted-charts`](node_modules/react-native-gifted-charts/src/PieChart/index.tsx:8);
- `donut`, `showText`, `labelsPosition: 'outward'` ([`…/PieChart/types.d.ts:8`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:8), [`…/types.d.ts:25`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:25), [`…/types.d.ts:49`](node_modules/gifted-charts-core/dist/PieChart/types.d.ts:49)); `data` — [`sectorChartItems()`](src/features/finance/financeView.ts:1) (§4.1), нулевые секторы исключены;
- цвета секторов — из runtime-палитры ([`useTheme`](src/ui/ThemeProvider.tsx:1)); убыток и переплата — тон `danger`. Конкретные ключи палитры фиксируются на реализации, прямые импорты `palette` запрещены (§2, п. 8);
- **отрицательная прибыль**: сектор рисуется по модулю, подпись «Убыток: −N ₽» и `danger`-тон; под кругом — подсказка «Сектор показан по модулю, знак — в подписи и легенде»;
- **переплата**: отрицательный сектор «Не оплачено» → «Переплата: N ₽», `danger`-тон;
- **строка сверки**: [`breakdownLegendLines()`](src/features/finance/financeView.ts:1) выводятся списком (как легенда в [`RevenueChart.tsx:191`](src/features/finance/components/RevenueChart.tsx:191)) со знаковыми станками — сумма строк равна выручке;
- **доступность**: круг декоративен (`accessible={false}`, `importantForAccessibility="no-hide-descendants"`, как в [`RevenueChart.tsx:166`](src/features/finance/components/RevenueChart.tsx:166)); цифры дублируются легендой; заголовок блока — `accessibilityRole="header"`;
- **производительность**: круг отключает анимацию (`isAnimated={false}`, как [`BarChart`](src/features/finance/components/RevenueChart.tsx:187)); число секторов ≤ 6 — риск «тормозит» снят без виртуализации.

### 4.3. Подключение на экране [`src/app/(tabs)/finance.tsx:232`](src/app/(tabs)/finance.tsx:232)

Компонент ставится **между** [`RevenueChart`](src/app/(tabs)/finance.tsx:226) и [`TopsBlock`](src/app/(tabs)/finance.tsx:234):

```tsx
<RevenueChart … />           // строки 226–232, без изменений
<BreakdownPie breakdown={breakdown} />   // НОВОЕ: блок «Разложение выручки»
<TopsBlock … />               // строка 234, без изменений
```

- `breakdown` строится **мемоизированно** из уже прочитанной сводки: `useMemo(() => revenueBreakdown(summary), [summary])` (сводка — `summaryQuery.summary`, [`src/app/(tabs)/finance.tsx:118`](src/app/(tabs)/finance.tsx:118)); нового чтения нет (§2, п. 2);
- место выбрано рядом со сводкой и графиком: разложение объясняет ту же выручку периода, а строки расходов/налога идут ниже (детализация — ниже, смысл — выше);
- экран по-прежнему **ничего не считает** — связывает готовую сводку и презентационный компонент (принцип экрана, [`src/app/(tabs)/finance.tsx:6`](src/app/(tabs)/finance.tsx:6)).

Связь с периодом и базой — **автоматическая**: сводка читается по `period` и `basis` ([`src/app/(tabs)/finance.tsx:104`](src/app/(tabs)/finance.tsx:104)), а пирог — производное сводки. Смена периода/базы (включая `revenue_basis` в профиле) перестраивает и пирог.

### 4.4. Пустой период

- предикат `hasBreakdown(breakdown)` — истинно, когда `total > 0` (есть что раскладывать). Пирог рисуется **от выручки** (§2, п. 4), поэтому при `total === 0` разложения нет;
- вместо круга показывается [`EmptyState`](src/ui/EmptyState.tsx:1) с текстом «За этот период выручки нет» и действием «Выбрать период» — по образцу пустого ряда в [`RevenueChart.tsx:114`](src/features/finance/components/RevenueChart.tsx:114) и [пустой сводки](src/app/(tabs)/finance.tsx:210);
- **расходы без выручки** (`total === 0`, но `expenses > 0`): разложение не строится, но факт убытка виден в блоке «Чистая прибыль» ([`ProfitBlock`](src/features/finance/components/ProfitBlock.tsx:57), отрицательный `netProfit`); в пустом состоянии пирог об этом не умалчивает — подзаголовок уточняет «Выручки нет; расходы и убыток — в блоке прибыли ниже».

### 4.5. Тема

Всё в §4.1–4.4 — на runtime-теме EDIT-8: [`useThemedStyles`](src/ui/useThemedStyles.ts:1)/[`useTheme`](src/ui/ThemeProvider.tsx:1), стили — фабрика `createStyles(theme)` (как в [`RevenueChart.tsx:203`](src/features/finance/components/RevenueChart.tsx:203)); без прямых импортов `palette`.

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Домен | [`src/domain/__tests__/finance.test.ts:453`](src/domain/__tests__/finance.test.ts:453) | `revenueBreakdown`: **инвариант** `Σvalue === total` на ветках обычного периода, убытка, переплаты и выключенного налога; `orderLinked + general === expenses.total`; `tax === profit.tax` (ноль при `tax_in_net_profit = false`); `hasLoss`/`isOverpaid`; отменённый заказ не даёт вклада; пустой период → `total 0`, все секторы нули |
| Домен | [`src/domain/__tests__/finance.test.ts:1`](src/domain/__tests__/finance.test.ts:1) | Расширение `ExpenseSummary`: поля `orderLinked`/`general` аддитивны, `byCategory` и `total` **не изменились** (регрессия сводки) |
| Сервис | [`src/features/finance/__tests__/service.test.ts:1`](src/features/finance/__tests__/service.test.ts:1) | `assembleInputs` прокидывает `orderId` в расходы; расход отменённого заказа не попадает ни в `orderLinked`, ни в `total`; сумма разбиения равна итогу |
| Модель | [`src/features/finance/__tests__/financeView.test.ts:1`](src/features/finance/__tests__/financeView.test.ts:1) | `sectorChartItems`: `value === magnitude`, нулевые секторы исключены, порядок стабилен, `danger`-тон у убытка/переплаты; `breakdownLegendLines`: знаковые подписи, сумма строк = `total`; `hasBreakdown` |
| Стор | [`src/features/finance/__tests__/store.test.ts:82`](src/features/finance/__tests__/store.test.ts:82) | Пирог **не создаёт** новых ключей/чтений (регрессия): сводка читается прежним ключом, число чтений не растёт |
| Согласованность | [`src/features/finance/__tests__/financeView.test.ts:1`](src/features/finance/__tests__/financeView.test.ts:1) | `revenueBreakdown(summary).netProfit` совпадает с `summary.profit.netProfit` и (при `due_date`) с суммой `breakdown.netProfit` месячного ряда EDIT-12 |

Правило проекта: тесты не подменяют SQL независимой копией запросов — интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде [`node-sqlite`](src/data/__tests__/support/node-sqlite.ts:1).

---

## 6. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` ([`package.json:21`](package.json:21)). Каждая под-фаза завершается зелёным `npm run check`.

**Миграционные тесты не требуются:** схема и настройки не меняются, `bundle.generated.ts` не пересобирается (§3.5), нового ключа настройки нет. Существующие миграционные тесты ([`migrations.test.ts`](src/data/__tests__/migrations.test.ts:1), [`migration-integrity.test.ts`](src/data/__tests__/migration-integrity.test.ts:1)) остаются зелёными как регрессия.

**Регрессионный риск (учесть на реализации).** Добавление полей `orderLinked`/`general` в [`ExpenseSummary`](src/domain/finance.ts:748) может задеть тесты со строгим сравнением формы сводки: перед правкой прогнать `npm test` и, где требуется, привести ожидания к `toMatchObject` без ослабления проверяемых чисел.

---

## 7. Критерии приёмки

- [ ] Секторы формируются **только** из [`financeSummary()`](src/domain/finance.ts:800); второй формулы прибыли/налога/выручки в домене, сервисе и UI нет.
- [ ] Набор секторов ровно такой: **Себестоимость изделий + Затраты заказов + Общие расходы + Налог + Чистая прибыль + Не оплачено**; порядок детерминирован (§3.1).
- [ ] **Инвариант сходимости** `total = cost + expenses + tax + netProfit + due` выполняется на всех ветках и **проверяется тестом** (`isBalanced` истинно); `Σvalue === total` (§3.3, §5).
- [ ] Разделение расходов на «Затраты заказов» и «Общие расходы» делается в домене через аддитивный `orderId`/`ExpenseSummary` (§3.2); `orderLinked + general === expenses.total`; отбор согласован с отсевом отменённых заказов ([`src/features/finance/service.ts:214`](src/features/finance/service.ts:214)).
- [ ] Сектор «Налог» = `profit.tax` (тот же налог, что вычтен из прибыли); при `tax_in_net_profit = false` он нулевой, и это согласовано с [`profitLines`](src/features/finance/financeView.ts:546).
- [ ] **Отрицательная прибыль** отрисована явно: площадь — по модулю, знак «−» и тон `danger` — в подписи и легенде, есть пояснение «показан по модулю» (§3.3, §4.2); убыток **не** приводится к нулю.
- [ ] **Переплата** (`paid > total`) показана как отрицательный сектор «Не оплачено» → «Переплата», сходимость при этом сохраняется (§3.3).
- [ ] **Пустой период** (`total === 0`) показывает [`EmptyState`](src/ui/EmptyState.tsx:1) с действием «Выбрать период», без вырожденного круга; случай «расходы без выручки» объяснён (§4.4).
- [ ] Диаграмма стоит между графиком и топами ([`src/app/(tabs)/finance.tsx:232`](src/app/(tabs)/finance.tsx:232)); данных из базы берётся **то же** чтение сводки, нового чтения/ключа нет (§2, п. 2).
- [ ] Диаграмма следует **выбранному периоду** и `revenue_basis` автоматически (сводка читается по `period`/`basis`, [`src/app/(tabs)/finance.tsx:104`](src/app/(tabs)/finance.tsx:104)); согласована с EDIT-12 через общий `financeSummary`.
- [ ] UI построен на runtime-теме EDIT-8 ([`useThemedStyles`](src/ui/useThemedStyles.ts:1)/[`useTheme`](src/ui/ThemeProvider.tsx:1)), без прямых импортов `palette`; убыток/переплата — тон `danger` (как [`RevenueChart.tsx:142`](src/features/finance/components/RevenueChart.tsx:142)).
- [ ] Использован `PieChart` из установленного `react-native-gifted-charts@1.4.83` ([`package.json:58`](package.json:58)) с пропсами `data`/`donut`/`showText`/`labelsPosition`; новых пакетов нет.
- [ ] **Миграция не создаётся**, `bundle.generated.ts` не меняется, ключи настроек не добавляются (§3.5); существующие миграционные тесты зелёные.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты этапов 1–6 и правок EDIT-6…EDIT-12 остаются зелёными.
- [ ] Ручной прогон Android: за год пирог показывает секторы от выручки; сумма легенды сходится с выручкой; месяц/период-убыток (отрицательная прибыль) отрисован с «−» и тоном `danger`; пустой период даёт пустое состояние; смена `revenue_basis` в профиле перестраивает разложение.

---

## 8. Точка решения (ревью заказчиком)

1. **Сектор «Не оплачено» при переплате** (§3.3): балансирующий остаток `total − paid`, который становится **отрицательным** и показывается как «Переплата» (**рекомендовано** — сходимость сохраняется всегда) / либо зажать остаток доменным `revenue.due = 0` и принять расхождение суммы на величину переплаты (не рекомендовано).
2. **Отрисовка отрицательной прибыли** (§4.2): сектор по модулю + `danger` + знак в подписи (**рекомендовано**) / исключать убыточный сектор из круга и выносить убыток отдельной строкой.
3. **Цвета секторов**: набор из доступных тонов runtime-палитры (**рекомендовано**) / фиксированная палитра шести цветов (не рекомендуется — мешает светлым схемам темы).

---

## 9. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Правка **аддитивно расширяет** завершённый контракт этапа 5: [`ExpenseLike`](src/domain/finance.ts:224) получает необязательное `orderId`, а [`ExpenseSummary`](src/domain/finance.ts:748) — поля `orderLinked`/`general`. Это **пересмотр** формы сводки расхода со ссылкой на настоящую спецификацию (EDIT-13); `total`, `byCategory` и [`expensesByCategory`](src/domain/finance.ts:391) **не изменяются**, отметки этапа 5 остаются историческим следом.
- Задел EDIT-12 «общий источник данных `financeSummary`» ([`EDIT-12`](EDIT-12-REVENUE-PROFIT-CHART.md:126)) **используется**, а не переоткрывается: месячный ряд прибыли, переключатель «Выручка / Прибыль» и развилка о себестоимости при `payment_date` не пересматриваются.
- Реестр [UI-REVAMP](UI-REVAMP.md:31) держит строку `EDIT-13` со статусом «не начата» — при фиксации спецификации статус меняется на «спецификация готова»; сама строка и запись о EDIT-12 ([`UI-REVAMP.md:30`](UI-REVAMP.md:30)) **не удаляются**.
- Если ревью выберет вариант «зажать остаток» (§8, п. 1), пометку о пересмотре получит определение сектора `due` в [`revenueBreakdown`](src/domain/finance.ts:800) — сноска «пересмотрено правкой №8 (EDIT-13)» без удаления текста; при рекомендованном варианте пересмотров не возникает.

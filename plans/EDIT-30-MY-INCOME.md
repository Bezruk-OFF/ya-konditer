# Правка №3 пакета. Финансы: блок «Мои доходы» (единая диаграмма выручка + прибыль)

> Спецификация правки `EDIT-30` третьего пакета UI-REVAMP (строка реестра [`plans/UI-REVAMP.md`](UI-REVAMP.md:68)). Развивает блок графика из [этапа 5 «Финансы»](STAGE-5-FINANCE.md) (фаза 5.4, §7.2) и **пересматривает подачу** правки [EDIT-12](EDIT-12-REVENUE-PROFIT-CHART.md:1): вместо двух раздельных рядов с чипами «Выручка/Прибыль» на экране появляется **единая диаграмма** с двумя столбцами на каждый месяц (выручка + прибыль), горизонтальным листанием месяцев/лет и выбором месяца/года. Ниже — границы, контракты, решения и приёмка, **не реализация**.

> **Статус: готова (цикл завершён).** Дата: 2026-12-26. Цель: переименовать блок в **«Мои доходы»**, убрать подсказку, собрать **одну** диаграмму «выручка + прибыль» с тумблерами рядов, свободной от выбранного периода шкалой месяцев/лет, свайп-листанием в границах фактических продаж и блоком выбранного месяца/года под графиком. **Реализовано** (фазы Code + Сode ui) и **принято в Expo Go** (Правило 8). В ходе визуального гейта выявлен и устранён **дефект слоя данных** — см. **§11 РЕВИЗИЯ**: первоначальные `yearlyIncomeFromMonthly`/два раздельных ряда заменены на `monthlyIncomeSeries()` + `yearlyIncomeSeries()` (единая `financeSummary`), [`salesMonthBounds()`](../src/domain/finance.ts:826) учитывает платежи при `payment_date`.

> **Связи.** Задание — [`plans/TASK-UI-REVAMP-3.md`](TASK-UI-REVAMP-3.md:200) §5 «EDIT-30», §7 (открытые вопросы). Предыдущая правка того же графика — [EDIT-12](EDIT-12-REVENUE-PROFIT-CHART.md:1). Реестр и «Правила работы» (в т.ч. Правило 8 — визуальный гейт, Правило 9 — одна спецификация на вызов архитектора) — [`plans/UI-REVAMP.md`](UI-REVAMP.md:6).

> **Не переоткрывает завершённые циклы.** Решения [EDIT-12](EDIT-12-REVENUE-PROFIT-CHART.md:1) (месячный ряд прибыли через `splitInputsByMonth`/`financeSummary` — без второй формулы; база `revenue_basis`; убыток со знаком) **сохраняются** и переиспользуются. Изменяется только **подача** (один график вместо режимов) и добавляется независимая от периода шкала. Формулы прибыли/налога/выручки не пересматриваются. Правка **не смешивается** с `EDIT-31` (топ изделий), `EDIT-32` (заголовок «Финансы» и чистка блоков), `EDIT-33` (экспорт), `EDIT-28` (реактивность НПД — завершена). Завершённые пункты EDIT-12 не удаляются — см. §10.

---

## 1. Границы и цель (in scope / out of scope)

**Сквозной сценарий.** Кондитер открывает «Финансы» и видит блок **«Мои доходы»**: одна диаграмма, где за каждый месяц рядом стоят **голубой** столбец выручки и **зелёный** столбец прибыли (убыточный месяц — **красный**), прибыль чуть перекрывает выручку. Кнопками «Выручка» и «Прибыль» рядов можно включать/выключать. Диаграмма **не зависит от выбранного периода** — всегда показана шкала сумм и шкала месяцев; открывается на **текущем месяце**, листается горизонтальным свайпом в пределах от первого до последнего месяца продаж. Кнопка-текст «Месяц/Год» переключает шкалу. Под графиком — **только выбранный** месяц (по умолчанию текущий) с суммой **выручки и прибыли одновременно**; месяц выбирается тапом по столбцу, год — тапом по году.

**Текущее состояние (проверено по коду):**

- [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:76) — презентационный: **режим** `'revenue' | 'profit'` ([`RevenueChart.tsx:48`](../src/features/finance/components/RevenueChart.tsx:48)), пары [`Chip`](../src/ui/Chip.tsx:1) ([`:95`](../src/features/finance/components/RevenueChart.tsx:95)), **один ряд** за раз; заголовок захардкожен «Выручка по месяцам» / «Прибыль по месяцам» ([`:92`](../src/features/finance/components/RevenueChart.tsx:92)); подсказка «Наведите пальцем на столбец…» ([`:159`](../src/features/finance/components/RevenueChart.tsx:159)); легенда списком ([`:191`](../src/features/finance/components/RevenueChart.tsx:191));
- два раздельных периода-зависимых ключа: [`useRevenueSeries`](../src/features/finance/hooks.ts:100) / [`useProfitSeries`](../src/features/finance/hooks.ts:140), ключи [`financeSeriesKey`](../src/features/finance/keys.ts:76) / [`financeProfitSeriesKey`](../src/features/finance/keys.ts:88); источник — [`monthlyRevenueSeries()`](../src/domain/finance.ts:592) и [`monthlyProfitSeries()`](../src/domain/finance.ts:769);
- экран [`finance.tsx`](<../src/app/(tabs)/finance.tsx:235>) монтирует `<RevenueChart>`, режим графика — `useState` ([`:93`](<../src/app/(tabs)/finance.tsx:93>), решение EDIT-12 §2 п. 5);
- библиотека столбцов — [`react-native-gifted-charts`](../package.json:58), установлена версия **1.4.83** ([`package.json`](../package.json:58), [`node_modules/react-native-gifted-charts/package.json`](../node_modules/react-native-gifted-charts/package.json:3)).

**Объём правки (in scope):**

- **домен (чистый, [`src/domain/finance.ts`](../src/domain/finance.ts:1)):** границы листания [`salesMonthBounds()`](#31-новые-доменные-контракты) и группировка месяц→год [`yearlyIncomeFromMonthly()`](#31-новые-доменные-контракты) — без новых финансовых формул;
- **сервис/стор/ключи/хуки ([`src/features/finance/`](../src/features/finance/)):** независимый от периода ряд «доход» [`incomeSeriesFromInputs()`](../src/features/finance/service.ts:1), ключ [`financeIncomeKey()`](../src/features/finance/keys.ts:1), действие [`loadIncomeSeries()`](../src/features/finance/store.ts:1), хук `useIncomeSeries`, расширение инвалидации записи заказа (§4.3);
- **чистые модели графика ([`financeView.ts`](../src/features/finance/financeView.ts:1)):** построение пар столбцов «выручка+прибыль» и их шкалы (§5.1);
- **UI-блок «Мои доходы»:** замена [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:76) на [`IncomeChart`](../src/features/finance/components/IncomeChart.tsx:1) (двойные столбцы, тумблеры рядов, свайп, селектор «Месяц/Год», выбор месяца/года, блок под графиком) и подключение на экране ([`finance.tsx`](<../src/app/(tabs)/finance.tsx:235>)) (§5).

**Вне объёма (out of scope):**

- **заголовок «Финансы», «Период», «Сводка», «НПД», «Расходы», «Топы», «Экспорт»** — правки `EDIT-32`/`EDIT-31`/`EDIT-33`. Экран трогается **только** в точке монтирования графика;
- **изменение формул** прибыли/налога/выручки: они остаются ровно в [`calculateNetProfit()`](../src/domain/tax.ts:238) через [`financeSummary()`](../src/domain/finance.ts:847) (инвариант модуля, [`finance.ts`](../src/domain/finance.ts:8)); «одна формула на понятие» (TASK §4 п. 7);
- **сохранение выбора** режима/месяца/видимых рядов в настройках: это **временное состояние** React, не ключ реестра настроек (§2, п. 5);
- **удаление** существующих `monthlyRevenueSeries`/`monthlyProfitSeries`/`loadSeries`/`loadProfitSeries`/`useRevenueSeries`/`useProfitSeries`: они остаются публичным API и источником истины (§2, п. 8);
- **схема БД и миграции** — не меняются (§4.4).

---

## 2. Ключевые решения и обоснования

1. **Единая диаграмма — плоско `data` с двумя `barDataItem` на месяц (техника двойного столбца).** Библиотека рисует столбцы из плоского массива `data: barDataItem[]` ([`types.d.ts:183`](../node_modules/gifted-charts-core/dist/BarChart/types.d.ts:183)); позиция каждого столбца считается накопительно: `leftSpacing += (data[i].spacing ?? propSpacing) + (data[i].barWidth || barWidth)` ([`RenderBars.js:17-21`](../node_modules/gifted-charts-core/dist/BarChart/RenderBars.js:17)). Значит **`spacing` можно задавать по каждому элементу** (в т.ч. **отрицательным**) — это и есть рычаг для «рядом + перекрытие». Раскладка месяца `M`:
   - элемент выручки — `{ value: revenueРуб, frontColor: голубой, barWidth: BW, spacing: −overlap }`;
   - элемент прибыли — `{ value: profitРуб, frontColor: зелёный/красный, barWidth: BW, spacing: monthGap }`.

   Тогда левый край прибыли = левый край выручки + `BW − overlap` → прибыль **перекрывает** выручку на `overlap` px; следующий месяц начинается через `monthGap`. Шаг месяца = `2·BW − overlap + monthGap` (используется для `scrollRef.scrollTo`, §2, п. 4). Итоговая ширина (`totalWidth`, [`index.js:207`](../node_modules/gifted-charts-core/dist/BarChart/index.js:207)) учитывает per-item `spacing` — скролл корректен.

2. **Порядок слоёв: «выручка сзади, прибыль спереди».** Автоматически библиотека поднимает **ранний** элемент: `zIndex: data.length − index` действует при `side !== 'right'` ([`RenderBars.tsx:275`](../node_modules/react-native-gifted-charts/src/BarChart/RenderBars.tsx:275)). По умолчанию (без `side`) **выручка** (индекс `2i`) оказалась бы **поверх** прибыли — это противоположно требованию. Решение: передать `side="right"` — тогда `zIndex` не задаётся, и **позже отрисованный элемент (прибыль) ложится сверху**. Для 2D-столбцов (`isThreeD=false`) `side` влияет только на эту строку `zIndex`, на геометрию — нет. *Резерв*, если на каком-то устройстве порядок не сработает: поменять элементы местами (прибыль первым, выручка вторым) и/или инвертировать знаки `spacing` — фиксируется по итогам визуального гейта (Правило 8).

3. **Диаграмма не привязана к выбранному периоду — ряд «доход» со своей шкалой.** Сейчас ряд строится по периоду экрана (`day/week/month/year/custom`, [`finance.tsx:96`](<../src/app/(tabs)/finance.tsx:96>)). Требуется независимая шкала: **от первого до последнего месяца продаж**. Вводится отдельный **периодо-независимый** ряд (§4): сервис берёт границы из фактических данных ([`salesMonthBounds()`](#31-новые-доменные-контракты)) и строит месячный ряд **на этот диапазон** существующими функциями. Ключ кэша — `finance|income|<база>` (без периода). Смена периода экрана диаграмму **не трогает** (не перечитывает, не очищает).

4. **Листание — горизонтальный скролл самой библиотеки (свайп), без своего жеста.** Внутри `BarChart` — горизонтальный `ScrollView` ([`BarAndLineChartsWrapper/index.tsx:151`](../node_modules/react-native-gifted-charts/src/Components/BarAndLineChartsWrapper/index.tsx:151), `horizontal`/`scrollEnabled` ([`:185`](../node_modules/react-native-gifted-charts/src/Components/BarAndLineChartsWrapper/index.tsx:185)/[`:225`](../node_modules/react-native-gifted-charts/src/Components/BarAndLineChartsWrapper/index.tsx:225))). Если контент шире контейнера (а он шире — это весь диапазон продаж), пользователь листает месяцы **нативным горизонтальным драгом**; границы автоматически совпадают с диапазоном (вправо — до конца контента). Свой `Pan`-жест не вводится. Для вложенности в вертикальный `ScrollView` экрана ([`finance.tsx:180`](<../src/app/(tabs)/finance.tsx:180)) включается `nestedScrollEnabled`. Начальное положение — на текущем месяце через `scrollRef` + `scrollTo({ x })` (шаг месяца из §2, п. 1); встроенный `scrollToIndex` не годится (его шаг — `barWidth + spacing`, а у нас **пары** столбцов с разным `spacing`).

5. **Где хранить выбор — временное состояние React (не настройка).** Режим «Месяц/Год», выбранный месяц/год и видимость рядов — это **состояние блока/экрана** (`useState`), а не сохранённая настройка: ключей в реестре настроек не заводим, миграция не нужна (прецедент — EDIT-12 §2 п. 5, [`finance.tsx:93`](<../src/app/(tabs)/finance.tsx:93>)). Владелец состояния — сам блок [`IncomeChart`](../src/features/finance/components/IncomeChart.tsx:1) (взаимодействия с другими блоками у него нет), что эквивалентно «состоянию экрана» и не засоряет [`finance.tsx`](<../src/app/(tabs)/finance.tsx:1>) пропсами.

6. **Поведение «сегодня» при загрузке.** Дефолт: `mode='month'`, оба ряда **включены**, выбран **текущий месяц**. Начальный скролл — к текущему месяцу, **ограниченному** диапазоном продаж: `target = clamp(месяц(today), firstMonth, lastMonth)`. Если текущий месяц внутри диапазона — виден и выбран он; если он **позже** последнего месяца продаж — показывается и выбирается последний месяц с данными; если **раньше** первого — первый. В режиме «Год» — аналогично с текущим годом.

7. **Режим «Год» — группировка того же месячного ряда, без второго источника.** Годовая шкала строится **суммированием** уже посчитанных месячных значений одного и того же ряда «доход» по календарным годам ([`yearlyIncomeFromMonthly()`](#31-новые-доменные-контракты)). Это не вторая формула: суммы копеек складываются существующим [`sumKopecks()`](../src/domain/money.ts:102), значения берутся из того же месячного ряда. Отдельных годовых ключей/чтений нет.

8. **Старые период-зависимые ряды сохраняются.** `monthlyRevenueSeries`/`monthlyProfitSeries` (домен) остаются источником истины и переиспользуются новым рядом; `loadSeries`/`loadProfitSeries` и хуки `useRevenueSeries`/`useProfitSeries` **не удаляются** (публичный API стора), но диаграмма на них больше не опирается. Так минимизируется радиус правки и остаются зелёными тесты EDIT-12.

9. **Цвета — от runtime-палитры EDIT-8.** Выручка — голубой `theme.palette.info` (свет: `#2C6E9B`, тёмная: `#7FB6DB` — [`theme.ts:123`](../src/domain/theme.ts:123)/[`:202`](../src/domain/theme.ts:202)); прибыль — зелёный `theme.palette.success` ([`theme.ts:117`](../src/domain/theme.ts:117)); отрицательная прибыль — красный `theme.palette.danger` ([`theme.ts:119`](../src/domain/theme.ts:119)). Цвет **включённой** кнопки-тумблера равен цвету её столбца (выручка → `info`, прибыль → `success`; для убытка столбец красный, но тумблер «Прибыль» остаётся зелёным — он обозначает ряд, а не знак месяца). Прямых импортов `palette` нет — [`useThemedStyles`](../src/ui/useThemedStyles.ts:1)/[`useTheme`](../src/ui/ThemeProvider.tsx:1).

10. **Шкала сумм общая для обоих рядов.** `maxValue` = максимум по видимым столбцам (выручка и положительная прибыль), `mostNegativeValue` = минимум прибыли, не выше нуля. Диаграмма сохраняет ось и разметку как в EDIT-12 ([`RevenueChart.tsx:167-188`](../src/features/finance/components/RevenueChart.tsx:167)); формула прибыли может быть отрицательной — убыток рисуется столбцом вниз (EDIT-12 §2 п. 7, сохраняется).

**Поток данных (диаграмма).**

```mermaid
flowchart LR
    A[Заказы + платежи + расходы] --> B[readFinanceInputs]
    B --> C[salesMonthBounds с платежами]
    C --> D[monthlyIncomeSeries единая сводка месяца]
    C --> E2[yearlyIncomeSeries отдельная сводка года]
    D --> E[incomeSeries в сторе под ключом finance income база]
    E2 --> E
    E --> F[useIncomeSeries]
    F --> G[IncomeChart]
    G --> H[месячная шкала]
    G --> I[годовая шкала]
```

---

## 3. Контракты: домен (чистый)

Живёт в [`src/domain/finance.ts`](../src/domain/finance.ts:1) рядом с существующими рядами; модуль остаётся чистым (ни React, ни БД).

### 3.1. Новые доменные контракты

Границы листания — по фактическим продажам; правило месяца привязки **то же**, что у ряда выручки ([`finance.ts:608`](../src/domain/finance.ts:608)): `due_date` → `order.dueDate`, `payment_date` → `order.paidOn`; отменённые исключаются [`isFinanceCountedOrder()`](../src/domain/finance.ts:258).

```ts
/** Границы месяцев с фактическими продажами (для листания диаграммы). */
export interface SalesMonthBounds {
  /** Первый месяц с продажами, YYYY-MM-01; null — продаж нет. */
  first: DateOnly | null;
  /** Последний месяц с продажами, YYYY-MM-01; null — продаж нет. */
  last: DateOnly | null;
}

/**
 * Первый и последний месяцы, в которые попадает хотя бы один заказ по базе.
 * Правило привязки месяца — то же, что в monthlyRevenueSeries (не дублируется
 * вслепую: вынесено как единственное выражение, покрыто тестом).
 */
export function salesMonthBounds(
  orders: readonly FinanceOrder[],
  basis: RevenueBasis,
): SalesMonthBounds;
```

Точка месячного ряда «доход» (выручка и прибыль одного месяца вместе) и сам ряд:

```ts
/** Месяц диаграммы «Мои доходы»: выручка и чистая прибыль вместе. */
export interface IncomeMonthPoint {
  /** Первое число месяца, YYYY-MM-01. */
  month: DateOnly;
  /** Выручка месяца, копейки (из monthlyRevenueSeries). */
  revenue: Kopecks;
  /** Чистая прибыль месяца, копейки (из monthlyProfitSeries; может быть < 0). */
  profit: Kopecks;
}

/** Ряд «доход»: месячные точки и фактический диапазон шкалы. */
export interface IncomeSeries {
  months: IncomeMonthPoint[];
  /** Первый месяц показанной шкалы (граница или текущий месяц, если данных нет). */
  firstMonth: DateOnly;
  /** Последний месяц показанной шкалы. */
  lastMonth: DateOnly;
}
```

Годовая группировка (режим «Год») — из того же месячного ряда:

```ts
/** Год диаграммы «Мои доходы»: сумма года по месяцам. */
export interface IncomeYearPoint {
  /** Календарный год, YYYY. */
  year: string;
  revenue: Kopecks;
  profit: Kopecks;
}

/**
 * Сворачивает месячные точки в годы. Ни одна формула не пересчитывается:
 * складываются УЖЕ посчитанные месячные значения (sumKopecks), годы идут
 * по возрастанию, месяцы без данных (нули) на результат не влияют.
 */
export function yearlyIncomeFromMonthly(
  months: readonly IncomeMonthPoint[],
): IncomeYearPoint[];
```

### 3.2. Инварианты

- сумма `revenue` по годам равна сумме `revenue` по месяцам (и аналогично `profit`) — группировка по построению;
- `salesMonthBounds` возвращает `{ first: null, last: null }` при отсутствии считаемых заказов; диапазон всегда `first ≤ last` (первое число месяца);
- ряд «доход» содержит **непрерывные** месяцы `first..last`, месяцы без данных — точки с нулями (как [`monthlyRevenueSeries`](../src/domain/finance.ts:584));
- **регрессия:** `monthlyRevenueSeries`, `monthlyProfitSeries`, `splitInputsByMonth`, `financeSummary` **не изменены**.

> **РЕВИЗИЯ (§11).** Годовой ряд в реализации — не `yearlyIncomeFromMonthly()`, а [`yearlyIncomeSeries()`](../src/domain/finance.ts:865) (отдельная годовая сводка, не сумма месяцев). `yearlyIncomeFromMonthly()` сохранена как публичная чистая функция и покрыта тестом, но источником годового ряда не является.

---

## 4. Контракты: сервис / стор / ключи / хуки / инвалидация

### 4.1. Сервис ([`src/features/finance/service.ts`](../src/features/finance/service.ts:1))

Новый сборщик ряда «доход» — адаптер, арифметику не считает, только компонует существующие доменные функции:

```ts
/**
 * Ряд «доход» для диаграммы, НЕЗАВИСИМЫЙ от периода экрана: диапазон берётся
 * из фактических продаж (salesMonthBounds) либо сворачивается к текущему месяцу,
 * если продаж нет. Выручку и прибыль считают существующие monthlyRevenueSeries
 * и monthlyProfitSeries — второй формулы нет.
 */
export function incomeSeriesFromInputs(
  inputs: FinanceInputs,
  basis: RevenueBasis,
  today: DateOnly,
): IncomeSeries;
```

Алгоритм: `bounds = salesMonthBounds(inputs.orders, basis)`; `span = bounds.first && bounds.last ? { from: bounds.first, to: bounds.last } : { from: startOfMonthDateOnly(today), to: startOfMonthDateOnly(today) }`; `revenue = monthlyRevenueSeries(inputs.orders, span, basis)`; `profit = monthlyProfitSeries(<тот же вход, что в profitSeriesFromInputs>, span, basis)`; сшивка по индексу месяца в [`IncomeMonthPoint`](#31-новые-доменные-контракты). Маппинг `FinanceInputs → FinanceSummaryInputWithMonthSource` переиспользуется из [`profitSeriesFromInputs`](../src/features/finance/service.ts:284) (общий приватный хелпер, второй сборки нет).

> **РЕВИЗИЯ (§11).** Фактическая подпись — [`incomeSeriesFromInputs()`](../src/features/finance/service.ts:308). Значение месяца берётся из **одной** [`monthlyIncomeSeries()`](../src/domain/finance.ts:838), а не из двух рядов; годы — [`yearlyIncomeSeries()`](../src/domain/finance.ts:865); границы — [`salesMonthBounds(orders, basis, payments)`](../src/domain/finance.ts:915) с платежами при `payment_date`.

### 4.2. Ключи ([`src/features/finance/keys.ts`](../src/features/finance/keys.ts:1))

```ts
/** Префикс ключей ряда «доход» (диаграмма «Мои доходы»). */
export const FINANCE_INCOME_PREFIX = 'finance|income|';

/** Ключ ряда «доход»: без периода — шкала диаграммы свободна от выбранного периода. */
export function financeIncomeKey(basis: RevenueBasis): string; // `finance|income|<база>`
```

Ключ включает **только базу** (`due_date`/`payment_date`), но **не период**: смена периода экрана не перечитывает диаграмму; смена базы — перечитывает. Ключ начинается с [`FINANCE_PREFIX`](../src/features/finance/keys.ts:31) (`finance|`), поэтому **инвалидация всей финансовой группы его уже покрывает** ([`FINANCE_CACHE_PREFIXES`](../src/features/finance/store.ts:90)).

### 4.3. Стор и инвалидация ([`src/features/finance/store.ts`](../src/features/finance/store.ts:93))

- в состояние добавляется `incomeSeries: Record<string, IncomeSeries>`;
- в действия ([`FinanceStoreActions`](../src/features/finance/store.ts:111)) — `loadIncomeSeries(basis, today, options?)` по образцу [`loadProfitSeries`](../src/features/finance/store.ts:265): одно чтение [`readFinanceInputs()`](../src/features/finance/service.ts:279), затем `incomeSeriesFromInputs(...)`; запись через общий `run(...)`/`skip(...)`;
- **инвалидация записи заказа расширяется:** [`invalidateOrderWrites()`](../src/features/finance/store.ts:409) сейчас метит только `FINANCE_SUMMARY_PREFIX` + `FINANCE_SERIES_PREFIX`; добавляется `FINANCE_INCOME_PREFIX`, иначе запись заказа/платёж не обновит диаграмму до пересоздания кэша. Инвалидация расходов ([`invalidateExpenseWrite`](../src/features/finance/store.ts:363)) уже использует `FINANCE_PREFIX` — её менять не нужно;
- мост налоговых настроек/публикаций ([`subscribeFinanceInvalidation`](../src/features/finance/settingsBridge.ts:73), EDIT-28) вызывает тот же `invalidateOrderWrites()` → диаграмма устаревает согласованно, отдельной подписки не требуется.

### 4.4. Хуки ([`src/features/finance/hooks.ts`](../src/features/finance/hooks.ts:1)) и схема

```ts
/** Ряд «доход» (выручка+прибыль помесячно) для диаграммы «Мои доходы». */
export function useIncomeSeries(basis: RevenueBasis, today: DateOnly): {
  series: IncomeSeries | undefined;
  settled: boolean;
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
  reload: () => void;
};
```

Жизненный цикл — как у [`useProfitSeries`](../src/features/finance/hooks.ts:140). **Схема и миграции не меняются:** ряд — производное представление существующих колонок (`orders.due_date`, `orders.status`, `orders.cost_snapshot`, `payments.paid_at`, `expenses.date`); `today` в ключ не входит (влияет только на пустой случай), `bundle.generated.ts` не пересобирается, существующие миграционные тесты остаются зелёными.

---

## 5. Изменения UI

### 5.1. Чистые модели графика ([`src/features/finance/financeView.ts`](../src/features/finance/financeView.ts:1))

По образцу [`revenueChartPoints()`](../src/features/finance/financeView.ts:260)/[`profitChartPoints()`](../src/features/finance/financeView.ts:321) (значения в рублях через [`kopecksToRubles()`](../src/domain/money.ts:48), подписи — существующие [`monthShortLabel()`](../src/features/finance/financeView.ts:271)/[`formatMonthTitle()`](../src/lib/dates.ts:223)):

```ts
/** Пара столбцов одного месяца/года: выручка и прибыль в рублях. */
export interface IncomeBarPair {
  key: string;                 // 'YYYY-MM-01' (месяц) или 'YYYY' (год)
  label: string;               // короткая подпись оси
  revenueRub: number;          // выручка, рубли (для BarChart)
  profitRub: number;           // прибыль, рубли (знак сохранён)
  accessibilityLabel: string;  // «Декабрь 2026: выручка 12 000 ₽, прибыль −3 000 ₽»
}

export function incomeBarsForMonths(series: IncomeSeries): IncomeBarPair[];
export function incomeBarsForYears(years: readonly IncomeYearPoint[]): IncomeBarPair[];
export function incomeMaxValue(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): number;
export function incomeMinValue(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): number;
export function incomeHasData(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): boolean;
/** Подпись выбранного месяца/года для блока под графиком. */
export function incomeSelectionTitle(selection: IncomeSelection): string;
```

`IncomeVisibility = { revenue: boolean; profit: boolean }`. `incomeMaxValue`/`incomeMinValue` учитывают **только видимые** ряды; `incomeMaxValue` = максимум выручки и положительной прибыли, `incomeMinValue` = минимум прибыли (≤ 0).

### 5.2. Компонент [`IncomeChart`](../src/features/finance/components/IncomeChart.tsx:1) (заменяет [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:76))

**Пропсы (презентационный; состояние — внутри блока):**

```ts
export type IncomeChartProps = {
  series: IncomeSeries | undefined;   // ряд «доход» (готовые точки из домена)
  today: DateOnly;                    // «сегодня» для дефолта месяца/скролла
  settled: boolean;                   // чтение завершилось (различать «нет данных»/«грузим»)
};
```

**Структура блока:**

- **Заголовок «Мои доходы»** (левая часть строки). **Справа — кнопка-текст «Месяц/Год» без рамок и фона** (один [`Pressable`](../src/ui/Chip.tsx:1)-аналог, стиль «ссылки», как «Период» в [EDIT-17](EDIT-17-ORDERS-FILTERS.md:1)); подпись — **режим, в который переключимся** («Год» в месячном режиме, «Месяц» в годовом), `accessibilityRole="button"`, зона нажатия ≥ `hitSlopSize`.
- **Подсказка «Наведите пальцем на столбец…» удаляется** ([`RevenueChart.tsx:159`](../src/features/finance/components/RevenueChart.tsx:159)).
- **Тумблеры рядов:** две текстовые кнопки **«Выручка»** (акцент `info`) и **«Прибыль»** (акцент `success`), по умолчанию **включены обе**. Это не взаимоисключающий выбор (как было у `Chip`-режима EDIT-12), а **независимые переключатели видимости**: выключенная кнопка — приглушённая (`textMuted`), включённая — цветом своего столбца. Обе выключить нельзя (минимум один ряд виден; повторный «выкл» последнего игнорируется либо блок показывает подсказку — финал по визуальному гейту).
- **Диаграмма (один [`BarChart`](../node_modules/react-native-gifted-charts/src/BarChart/index.tsx:1)):** `data` из пар §2 п. 1–2, `side="right"`, `nestedScrollEnabled`, `roundedTop`, `isAnimated={false}`, `maxValue`/`mostNegativeValue` из §5.1, `formatYLabel`/оси — как сейчас ([`RevenueChart.tsx:185`](../src/features/finance/components/RevenueChart.tsx:185)). Легенду-список ([`:191`](../src/features/finance/components/RevenueChart.tsx:191)) заменяет **блок выбранного месяца/года** (ниже). График остаётся декоративным для скринридера, цифры озвучивает блок под ним.
- **Свайп-листание:** нативный горизонтальный скролл библиотеки (свой жест не вводится, §2, п. 4); начальная позиция — `scrollRef.scrollTo({ x })` к текущему месяцу/году с ограничением диапазоном (§2, п. 6). При «Месяц» листаются месяцы `first…last`, при «Год» — годы `first…last`.
- **Выбор:** `onPress` элемента-столбца (или его подписи) → запоминается выбранный месяц/год (`selected`); в годовом режиме выбор года — тапом по столбцу/подписи года.
- **Блок под графиком** (единственный «выбранный»): заголовок-подпись выбранного месяца/года ([`formatMonthTitle()`](../src/lib/dates.ts:223) или «2026») и **две строки одновременно** — «Выручка» ([`MoneyText`](../src/ui/MoneyText.tsx:26), тон `default`/`info`) и «Прибыль» (тон `success` при ≥ 0, `danger` при < 0). Никакого списка по всем месяцам.
- **Пустое состояние** — когда в видимых рядах нет ненулевых точек: [`EmptyState`](../src/ui/EmptyState.tsx:1) с текстом «Пока нет продаж» (CTA периода не нужен: диаграмма не привязана к периоду).

**Оформление:** стили — фабрика `createStyles(theme)` на runtime-теме EDIT-8 ([`RevenueChart.tsx:203`](../src/features/finance/components/RevenueChart.tsx:203)); без прямых импортов `palette`.

### 5.3. Подключение на экране ([`finance.tsx`](<../src/app/(tabs)/finance.tsx:235>))

- импорт `RevenueChart`/`RevenueChartMode` → `IncomeChart`; состояние `chartMode` ([`:93`](<../src/app/(tabs)/finance.tsx:93>)) и `useRevenueSeries`/`useProfitSeries` ([`:106`](<../src/app/(tabs)/finance.tsx:106)/[`:109`](<../src/app/(tabs)/finance.tsx:109>)) из монтирования графика убираются;
- добавляется `const income = useIncomeSeries(basis, today)`; монтируется `<IncomeChart series={income.series} today={today} settled={income.settled} />`;
- **остальной экран не трогается** (заголовок, «Период», «Сводка», пирог, топы, расходы, НПД, экспорт) — это зона `EDIT-31`/`EDIT-32`/`EDIT-33`.

---

## 6. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Домен | [`src/domain/__tests__/finance.test.ts`](../src/domain/__tests__/finance.test.ts:499) | `salesMonthBounds`: min/max месяц по `due_date` и `payment_date`; отменённый заказ не расширяет границы; пустой список → `{ first: null, last: null }`. `yearlyIncomeFromMonthly`: сумма годовых `revenue`/`profit` равна сумме месячных; месяцы-нули не влияют; порядок лет по возрастанию. **Регрессия:** `monthlyRevenueSeries`/`monthlyProfitSeries`/`financeSummary` не изменены |
| Сервис | [`src/features/finance/__tests__/service.test.ts`](../src/features/finance/__tests__/service.test.ts:1) | `incomeSeriesFromInputs`: диапазон = фактические границы; нет продаж → одна точка текущего месяца; выручка/прибыль совпадают с `monthlyRevenueSeries`/`monthlyProfitSeries` на том же диапазоне (второй формулы нет) |
| Ключи | [`src/features/finance/__tests__/keys.test.ts`](../src/features/finance/__tests__/keys.test.ts:39) | `financeIncomeKey`: формат `finance|income|<база>`; ключ начинается с `FINANCE_PREFIX`; **не содержит периода**; разные базы → разные ключи |
| Стор | [`src/features/finance/__tests__/store.test.ts`](../src/features/finance/__tests__/store.test.ts:82) | `loadIncomeSeries` кэшируется по ключу `finance|income|<база>`; `invalidateOrderWrites()` метит ряд «доход» устаревшим; `dataRevision` растёт; ошибка чтения не портит кэш |
| Модель | [`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) | `incomeBarsForMonths`/`incomeBarsForYears`: рубли из копеек, знак прибыли, подписи; `incomeMaxValue`/`incomeMinValue` — только по видимым рядам; `incomeHasData`; `incomeSelectionTitle` |

Правило проекта: тесты не подменяют SQL независимой копией запросов; интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде [`node-sqlite`](../src/data/__tests__/support/node-sqlite.ts:1). Существующие тесты EDIT-12 (`revenueChartPoints`/`profitChartPoints`/`chartMaxValue`/`hasRevenue`/`hasProfit`) остаются зелёными.

> **РЕВИЗИЯ (§11).** Покрытие дополнено ревизованными функциями: [`monthlyIncomeSeries()`](../src/domain/finance.ts:838)/[`yearlyIncomeSeries()`](../src/domain/finance.ts:865) и границы с платежами — [`finance.test.ts`](../src/domain/__tests__/finance.test.ts); периодо-независимый ряд — [`service.test.ts`](../src/features/finance/__tests__/service.test.ts)/[`store.test.ts`](../src/features/finance/__tests__/store.test.ts); ключ — [`keys.test.ts`](../src/features/finance/__tests__/keys.test.ts). `yearlyIncomeFromMonthly()` остаётся покрыта прежним тестом ([`finance.test.ts:1367`](../src/domain/__tests__/finance.test.ts:1367)).

---

## 7. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` ([`package.json`](../package.json:21)). **Миграционные тесты не требуются:** схема/настройки не меняются, новых ключей настроек нет, `bundle.generated.ts` не пересобирается (§4.4); существующие миграционные тесты остаются зелёными как регрессия. **Порядок (Правило 8):** сначала визуальный гейт в Expo Go, затем эти команды.

---

## 8. Критерии приёмки

- [ ] Блок называется **«Мои доходы»**; подсказка «Наведите пальцем на столбец…» **отсутствует**.
- [ ] **Единая диаграмма**: за каждый месяц показаны **одновременно** выручка и прибыль — два столбца рядом.
- [ ] Цвета: выручка **голубая** (`info`), прибыль **зелёная** (`success`), **отрицательная прибыль — красная** (`danger`).
- [ ] Прибыль **перекрывает** столб выручки; **выручка сзади, прибыль спереди** (§2 п. 2).
- [ ] Кнопки **«Выручка»** и **«Прибыль»** включают/отключают свой ряд; по умолчанию **обе включены**; у включённой кнопки цвет = цвету её столбца.
- [ ] Диаграмма **не привязана к выбранному периоду**: смена периода экрана её не перечитывает; всегда видны шкала сумм и шкала месяцев.
- [ ] При загрузке виден **текущий месяц** (либо ближайшая граница диапазона, если текущего месяца в продажах нет — §2 п. 6).
- [ ] **Горизонтальный свайп** листает месяцы влево/вправо **в пределах** первого и последнего месяца продаж (границы из [`salesMonthBounds()`](#31-новые-доменные-контракты)).
- [ ] Кнопка-текст **«Месяц/Год»** (без рамок) в строке заголовка переключает шкалу; в годовом режиме листаются годы в границах продаж.
- [ ] **Под графиком** — только **выбранный** месяц (или год) с суммой **выручки и прибыли одновременно**; по умолчанию — текущий месяц.
- [ ] Выбор месяца — **кликом по столбцу**; выбор года — **кликом по году** в диаграмме.
- [ ] Ряд «доход» построен **без второй формулы**: выручка и прибыль — существующие `monthlyRevenueSeries`/`monthlyProfitSeries` (через [`incomeSeriesFromInputs()`](../src/features/finance/service.ts:1)), год — группировка месяца ([`yearlyIncomeFromMonthly()`](#31-новые-доменные-контракты)). **РЕВИЗИЯ (§11):** в реализации месяц и год берутся из одной `financeSummary` — [`monthlyIncomeSeries()`](../src/domain/finance.ts:838)/[`yearlyIncomeSeries()`](../src/domain/finance.ts:865); год — отдельная годовая сводка, не сумма месяцев.
- [ ] **Миграция не создаётся**, ключи настроек не добавляются, `bundle.generated.ts` не меняется; `invalidateOrderWrites()` метит ряд «доход» (§4.3).
- [ ] Новый UI на runtime-теме EDIT-8 ([`useThemedStyles`](../src/ui/useThemedStyles.ts:1)/[`useTheme`](../src/ui/ThemeProvider.tsx:1)), без прямых импортов `palette`.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты EDIT-12 и этапов 1–6 остаются зелёными.
- [ ] Правка **не затрагивает** `EDIT-31`/`EDIT-32`/`EDIT-33`/`EDIT-28` (топ, заголовок/блоки, экспорт, реактивность НПД).
- [x] **РЕВИЗИЯ (§11):** месячные и годовые значения совпадают с блоком «Разложение выручки» за тот же период; «выручка последнего месяца = 0» устранена; [`salesMonthBounds()`](../src/domain/finance.ts:915) учитывает платежи при `payment_date`.

---

## 9. Ответы на открытые вопросы (§7 трекера и «Архитектор решает» §5 TASK)

| Вопрос | Ответ |
|---|---|
| **Двойной столбец в `gifted-charts`** | Плоский `data: barDataItem[]`, по два элемента на месяц; наложение — **отрицательным `spacing`** элемента выручки (§2 п. 1, подтверждено по [`RenderBars.js:17-21`](../node_modules/gifted-charts-core/dist/BarChart/RenderBars.js:17)). Порядок слоёв — `side="right"` (прибыль сверху, §2 п. 2). |
| **Границы листания (min/max месяцы с данными)** | Новая чистая доменная [`salesMonthBounds()`](#31-новые-доменные-контракты) по правилу привязки месяца ряда выручки; диапазон = `first…last`; нет продаж → текущий месяц. |
| **Поведение «сегодня» при первом запуске** | Дефолт: месяц-режим, оба ряда включены, выбран и показан текущий месяц; скролл к нему с `clamp(today, first, last)` (§2 п. 6). |
| **Где хранить выбор** | Временное состояние React (`useState`) внутри блока `IncomeChart` (режим, выбранный месяц/год, видимость рядов); **не настройка**, миграции нет (§2 п. 5). |
| **Режим «Год» — что добавить в домен** | Никакого нового чтения/периода: доменная [`yearlyIncomeFromMonthly()`](#31-новые-доменные-контракты) — группировка того же месячного ряда по годам (§2 п. 7). **РЕВИЗИЯ (§11):** в реализации год — отдельная годовая сводка [`yearlyIncomeSeries()`](../src/domain/finance.ts:865), не сумма месяцев. |
| **Как получить ряд, свободный от периода** | Новый периодо-независимый ключ `finance|income|<база>` + сервис `incomeSeriesFromInputs` + стор `loadIncomeSeries` + хук `useIncomeSeries` (§4). |

**Разделение слоёв.** **Домен:** `salesMonthBounds`, `IncomeMonthPoint`/`IncomeSeries`/`IncomeYearPoint`, `yearlyIncomeFromMonthly` (чистые, тестируемые без устройства); **РЕВИЗИЯ (§11):** рабочий источник — `monthlyIncomeSeries`/`yearlyIncomeSeries` (единая `financeSummary`), `salesMonthBounds` с платежами. **Сервис/стор/ключи/хуки:** `incomeSeriesFromInputs`, `financeIncomeKey`/`FINANCE_INCOME_PREFIX`, `loadIncomeSeries`, `useIncomeSeries`, расширение `invalidateOrderWrites`. **UI:** `IncomeChart` (двойные столбцы, тумблеры, свайп, селектор «Месяц/Год», выбор, блок под графиком) и чистые модели в `financeView.ts`.

---

## 10. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- **[EDIT-12](EDIT-12-REVENUE-PROFIT-CHART.md:1) — подача пересматривается, решения сохраняются.** Переключатель-режим `revenue|profit` на чипах ([`RevenueChart.tsx:95`](../src/features/finance/components/RevenueChart.tsx:95)) и два раздельных ключа графика заменяются единой диаграммой и рядом «доход». Решения EDIT-12 (месячный ряд прибыли через `splitInputsByMonth`/`financeSummary` — без второй формулы; база `revenue_basis`; убыток со знаком) **не отменяются**: они остаются источником (§2 п. 8). Ряд прибыли и его домен не переписываются.
- **Реестр** [`UI-REVAMP.md`](UI-REVAMP.md:68): строка `EDIT-30` переведена из «не начата» в «спецификация готова», затем — в **«готова»** (цикл завершён); сама строка и запись журнала не удаляются.
- **РЕВИЗИЯ в ходе визуального гейта (§11).** Исходный слой данных (§3.1 `yearlyIncomeFromMonthly`, §4.1 сшивка двух рядов) сохранён как история, но **пересмотрен**: месяц и год — из одной `financeSummary` ([`monthlyIncomeSeries()`](../src/domain/finance.ts:838)/[`yearlyIncomeSeries()`](../src/domain/finance.ts:865)); [`salesMonthBounds()`](../src/domain/finance.ts:915) учитывает платежи при `payment_date`. Причина — доменный дефект «выручка последнего месяца = 0» и рассинхрон месяца. См. §11.
- **Границы с соседями.** `EDIT-31` (топ изделий), `EDIT-32` (заголовок «Финансы» и чистка блоков), `EDIT-33` (экспорт) — отдельные циклы; `EDIT-28` (реактивность НПД) завершена и **только переиспользуется** (мост [`subscribeFinanceInvalidation`](../src/features/finance/settingsBridge.ts:73) → `invalidateOrderWrites`).
- **Точки, фиксируемые визуальным гейтом (Правило 8):** порядок слоёв столбцов (`side="right"`), величина `overlap`/`monthGap`/`BW`, способ центрирования подписи месяца под парой столбцов, поведение при попытке выключить оба ряда.

---

## 11. РЕВИЗИЯ (в ходе визуального гейта)

> **Статус: применена; цикл принят в Expo Go (Правило 8 — пройдена заказчиком).** Исходные формулировки §1–§10 **не удаляются** (правило «не удалять выполненные пункты»); ниже — пересмотр **слоя данных**, зафиксированный по итогам визуального гейта `EDIT-30`.

**Причина ревизии.** В ходе визуального гейта (Правило 8) заказчик выявил дефект **слоя данных**: **выручка последнего месяца всегда была нулевой**, а месяц привязки по `payment_date` расходился между двумя раздельными рядами. Реализация отклонилась от исходной спецификации (§3.1, §4.1) — пересматривается **источник значений** ряда «доход», а **не** UI-техника и не финансовые формулы.

**Что пересмотрено (слой данных, домен).**

1. **От `yearlyIncomeFromMonthly()` (группировка месяцев) к `monthlyIncomeSeries()` + `yearlyIncomeSeries()` (единая `financeSummary`).**
   - Вместо сшивки двух разных рядов (`monthlyRevenueSeries` для выручки + `monthlyProfitSeries` для прибыли) введена [`monthlyIncomeSeries()`](../src/domain/finance.ts:838): выручка и прибыль **одного месяца** берутся из **одной** [`financeSummary`](../src/domain/finance.ts:987) на **полных** границах месяца (`01…последнее число`) — значения совпадают с блоком «Разложение выручки»/«Сводка» за тот же месяц.
   - Год — **отдельная годовая сводка** [`yearlyIncomeSeries()`](../src/domain/finance.ts:865) на полных границах года (`01-01…12-31`), **не сумма месяцев**: при базе `payment_date` заказ с платежами в нескольких месяцах попал бы в каждый месяц, и сумма месяцев превысила бы годовую выручку. Так год совпадает с годовой сводкой при обеих базах.
   - [`yearlyIncomeFromMonthly()`](../src/domain/finance.ts:992) **не удалена** — остаётся публичной чистой функцией и покрыта тестом, но источником годового ряда больше не является.

2. **Первопричина «выручка последнего месяца = 0» и рассинхрон месяца.** Прежняя версия обрезала диапазон **началом** последнего месяца (`span.to = bounds.last` = `YYYY-MM-01`), поэтому заказы последнего месяца (`…-15` и т. п.) выпадали из границ периода — выручка последнего месяца обнулялась. Дополнительно выручку и прибыль считали **два разных ряда** с разными правилами привязки месяца при `payment_date` (месяц **последней** оплаты против «любой платёж месяца» в сводке) — значения месяца расходились. Теперь обе величины идут из **одной** сводки месяца — рассинхрон устранён, ряд согласован со сводкой.

3. **Исправление [`salesMonthBounds()`](../src/domain/finance.ts:915) — учёт платежей при `payment_date`.** Добавлен параметр `payments` по умолчанию `[]`: при базе `payment_date` границы расширяются до месяцев **любого** платежа заказа (а не только месяца последней оплаты), иначе месяц с одной лишь промежуточной оплатой не попал бы в диапазон и ряд разошёлся бы со сводкой того же месяца. Без `payments` поведение прежнее — месяц [`orderBasisDate()`](../src/domain/finance.ts:582); существующие вызовы и тесты не меняются. Сервис передаёт платежи: [`salesMonthBounds(inputs.orders, basis, inputs.payments)`](../src/features/finance/service.ts:315).

4. **Согласованность с блоком «Разложение выручки».** Месячные и годовые значения ряда «доход» совпадают с блоком «Разложение выручки» за тот же период (месяц — полная месячная сводка, год — полная годовая сводка) — подтверждено заказчиком на визуальном гейте.

**Что осталось как в исходном плане (не пересматривалось).**

- **UI-техника без изменений:** двойные столбцы (плоский `data` с двумя `barDataItem` на месяц, наложение отрицательным per-item `spacing` у выручки), **`side="right"`** (выручка сзади, прибыль спереди, §2 п. 1–2), нативный горизонтальный **свайп** библиотеки, **селектор «Месяц/Год»**, блок выбранного месяца/года под графиком, локальное состояние `useState` внутри [`IncomeChart`](../src/features/finance/components/IncomeChart.tsx:1) (§2 п. 5). Компонент остаётся **презентационным**: значения приходят готовыми из домена и не пересчитываются.
- **Ключ и стор без периода:** [`FINANCE_INCOME_PREFIX`](../src/features/finance/keys.ts:48) = `finance|income|`, [`financeIncomeKey()`](../src/features/finance/keys.ts:112) (только база), [`loadIncomeSeries()`](../src/features/finance/store.ts:328), [`useIncomeSeries()`](../src/features/finance/hooks.ts:182); [`invalidateOrderWrites()`](../src/features/finance/store.ts:478) по-прежнему метит `finance|summary|` + `finance|series|` + **`finance|income|`**.
- **Границы правки:** формулы прибыли/налога/выручки не менялись; схема/миграции не менялись; `financeSummary`/`splitInputsByMonth`/`monthlyRevenueSeries`/`monthlyProfitSeries` — источник без изменений; `EDIT-31`/`EDIT-32`/`EDIT-33`/`EDIT-28` не затрагиваются.

**Итог ревизии.** Ряд «доход» строится **без второй формулы** — но не сшивкой двух раздельных рядов, а **одной сводкой месяца** ([`monthlyIncomeSeries()`](../src/domain/finance.ts:838)) плюс **отдельной годовой сводкой** ([`yearlyIncomeSeries()`](../src/domain/finance.ts:865)); границы листания учитывают платежи при `payment_date`. UI-техника (двойные столбцы `spacing`/`side="right"`, свайп, селектор «Месяц/Год», локальный `useState`) — как в исходном плане (§2, §5).

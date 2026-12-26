# Правка №7. График выручки/прибыли

> Спецификация правки №7 реестра [UI-REVAMP](UI-REVAMP.md:30) (строка пакета №7, `EDIT-12`). Развивает блок графика из [этапа 5 «Финансы»](STAGE-5-FINANCE.md) (фаза 5.4, §7.2): существующий месячный ряд выручки дополняется **месячным рядом чистой прибыли**, и на графике появляется **переключатель «Выручка / Прибыль»**. Ниже — границы, контракты, развилка и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-23. Связанный код: [`finance.ts`](../src/domain/finance.ts:639) (`financeSummary`), [`tax.ts`](../src/domain/tax.ts:238) (`calculateNetProfit`), [`service.ts`](../src/features/finance/service.ts:210) (`readFinanceInputs`), [`store.ts`](../src/features/finance/store.ts:222) (`loadSeries`), [`keys.ts`](../src/features/finance/keys.ts:73) (`financeSeriesKey`), [`hooks.ts`](../src/features/finance/hooks.ts:99) (`useRevenueSeries`), [`financeView.ts`](../src/features/finance/financeView.ts:256) (`revenueChartPoints`), [`RevenueChart.tsx`](../src/features/finance/components/RevenueChart.tsx:41), [`finance.tsx`](<../src/app/(tabs)/finance.tsx:218>) (экран), [`settings.ts`](../src/data/settings.ts:240) (`revenue_basis`), [`profile.tsx`](../src/app/profile.tsx:417) (переключатель базы).

> **Не переоткрывает завершённые циклы.** Правки EDIT-6…EDIT-11 завершены и закоммичены ([UI-REVAMP](UI-REVAMP.md:24)); их решения не пересматриваются. Учтены две данности прошлых правок: EDIT-8 ввёл runtime-тему ([`useTheme`](../src/ui/ThemeProvider.tsx:1)/[`useThemedStyles`](../src/ui/useThemedStyles.ts:1)) — **любой новый UI строится только на ней**; EDIT-10/EDIT-11 закрепили паттерн «сервис → стор → хуки → чистая модель → презентационный компонент» — график расширяется тем же паттерном.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает раздел «Финансы» за год и на графике по месяцам одним касанием переключает **«Выручка» → «Прибыль»**: те же двенадцать столбцов пересчитываются в **чистую прибыль месяца** (по формуле домена `получено − себестоимость − расходы − налог`) без повторного чтения базы и без второй формулы. Выбор базы выручки (`revenue_basis`, [`profile.tsx`](../src/app/profile.tsx:417)) продолжает определять, по какой дате заказ попадает в месяц, — и график прибыли остаётся согласован с графиком выручки.

**Текущее состояние (проверено по коду):**

- месячный ряд **выручки** уже есть: домен [`monthlyRevenueSeries()`](../src/domain/finance.ts:555) отбирает заказы по базе (`due_date` — по `dueDate`, `payment_date` — по `paidOn`, [`finance.ts`](../src/domain/finance.ts:571)) и суммирует [`orderRevenueKopecks()`](../src/domain/finance.ts:284); точки без заказов дают ноль, а не пропуск ([`finance.ts`](../src/domain/finance.ts:550));
- ряд читается стором [`loadSeries()`](../src/features/finance/store.ts:222) (ключ [`financeSeriesKey`](../src/features/finance/keys.ts:73)) и хук [`useRevenueSeries()`](../src/features/finance/hooks.ts:99); **в `financeSummary` ряд не ходит** — `loadSeries` строит точку только из `orders`;
- **чистая прибыль** считается только через [`calculateNetProfit()`](../src/domain/tax.ts:238) внутри [`financeSummary()`](../src/domain/finance.ts:639) (вторая формула прямо запрещена — заголовок модуля [`finance.ts`](../src/domain/finance.ts:8)); `ProfitInput` = `paid`, `cost`, `expenses`, `tax` ([`tax.ts`](../src/domain/tax.ts:196));
- компонент [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:41) **презентационный**: принимает готовые точки, рисует `BarChart` (библиотека `react-native-gifted-charts`, `package.json`), оформлен на runtime-теме ([`RevenueChart.tsx`](../src/features/finance/components/RevenueChart.tsx:42)), заголовок захардкожен «Выручка по месяцам» ([`RevenueChart.tsx`](../src/features/finance/components/RevenueChart.tsx:71));
- **отсутствуют:** месячный ряд прибыли, тип точки прибыли, переключатель «Выручка / Прибыль».

**Объём правки (in scope):**

- доменная функция **разложения месячного ряда прибыли из того же входа `financeSummary`** (§3) — без второй формулы;
- расширение `FinanceInputs`/`readFinanceInputs` данными, нужными для помесячной агрегации (себестоимость по заказам; расходы с датой) (§4);
- новый ряд в сторе (`loadProfitSeries` / ключ под `FINANCE_SERIES_PREFIX`) и хук `useProfitSeries` (§4);
- **переключатель «Выручка / Прибыль»** в [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:41) и его подключение на экране ([`finance.tsx`](<../src/app/(tabs)/finance.tsx:218>)) (§6);
- чистая модель точек ряда прибыли в [`financeView.ts`](../src/features/finance/financeView.ts:256) (по образцу `revenueChartPoints`) (§6);
- **оформление развилки** о поведении себестоимости при базе `payment_date` (§5).

**Вне объёма (out of scope):**

- **круговая диаграмма разложения (EDIT-13)** — отдельная спецификация ([UI-REVAMP](UI-REVAMP.md:31)); здесь только **задел совместимости** (общий источник данных `financeSummary`, §3.3);
- изменение формулы прибыли, налога или выручки: формула остаётся ровно одна — [`calculateNetProfit()`](../src/domain/tax.ts:238) через [`financeSummary()`](../src/domain/finance.ts:639) (§2, п. 1);
- изменение существующего ряда выручки [`monthlyRevenueSeries()`](../src/domain/finance.ts:555) и его оси/подписей;
- хранение выбора «Выручка / Прибыль» в настройках: это **временное состояние экрана**, а не сохранённая настройка (§2, п. 5);
- правка экранов блоков «Сводка»/«Топы»/«Расходы»/«Налог и прибыль» ([`SummaryBlock`](../src/features/finance/components/SummaryBlock.tsx:24), [`ProfitBlock`](../src/features/finance/components/ProfitBlock.tsx:29)) — не входят.

**Границы итераций не переоткрываются.** Завершённые этапы 1–6 и правки EDIT-6…EDIT-11 сохраняются: правка поставляется отдельным документом, их отметки остаются историческим следом.

---

## 2. Ключевые решения и обоснования

1. **Месячный ряд прибыли — это разложение того же `financeSummary()`, а НЕ вторая формула.** Формула `прибыль = получено − себестоимость − расходы − налог` живёт ровно в одном месте — [`calculateNetProfit()`](../src/domain/tax.ts:238), вызываемом из [`financeSummary()`](../src/domain/finance.ts:639). Ряд строится так: **вход домена разбивается по месяцам**, и для каждого месяца вызывается **тот же `financeSummary()`** (с `period` = границы месяца), из результата берётся `profit`. Новая арифметика не пишется: домен уже умеет считать и выручку по базе, и налог, и прибыль. Это прямое продолжение инварианта «расхождение двух формул одной цифры — самый дорогой класс ошибок» ([`finance.ts`](../src/domain/finance.ts:8)).

2. **База прибыли — существующая настраиваемая `revenue_basis`.** Ключ уже есть: [`revenue_basis`](../src/data/schema.ts:118), определение [`DEFINITIONS.revenue_basis`](../src/data/settings.ts:240) (значения `due_date` / `payment_date`, дефолт [`due_date`](../src/data/settings.ts:242)); чтение на экране — [`useSetting('revenue_basis')`](<../src/app/(tabs)/finance.tsx:82>); переключатель в профиле — [`profile.tsx`](../src/app/profile.tsx:417). Ряд прибыли **обязан** использовать ту же базу, что и выручка, иначе два режима одного графика разъедутся (заказ в разные месяцы). Отдельная настройка «база прибыли» **не вводится**.

3. **Задел совместимости с EDIT-13 — общий источник данных.** Разложение строится из единого «сырого» входа финансов ([`FinanceInputs`](../src/features/finance/service.ts:54)), который готовит [`readFinanceInputs()`](../src/features/finance/service.ts:210). EDIT-13 (пирог от выручки с сектором «не оплачено») переиспользует **тот же вход** (`revenue.total` / `revenue.paid` / `revenue.due` и разложение себестоимости/расходов), а не собирает финансы заново. Поэтому в §3.3 вводится чистая функция разбиения входа по месяцам, возвращающая полное `FinanceSummaryInput` на каждый месяц, — её же сможет использовать EDIT-13. Согласованность входов гарантируется сервисом, а не дублированием чтения в UI.

4. **Ряд прибыли — отдельный ключ кэша рядом с рядом выручки.** Ключ [`financeSeriesKey`](../src/features/finance/keys.ts:73) остаётся за рядом выручки; ряд прибыли получает **отдельный** ключ под тем же префиксом [`FINANCE_SERIES_PREFIX`](../src/features/finance/keys.ts:34). Причина: значения различаются (выручка vs чистая прибыль), а инвалидация уже адресует префикс — обе выборки устаревают согласованно при записи заказа/платежа/расхода ([`store.ts`](../src/features/finance/store.ts:365), [`store.ts`](../src/features/finance/store.ts:319)). Ключ включает базу и период — как ряд выручки.

5. **Выбор «Выручка / Прибыль» — состояние экрана, а не настройка.** Переключатель не сохраняется между сессиями и не заводит ключ в реестр настроек: это визуальный режим одного блока (прецедент — выбор варианта периода как `useState` в [`FinanceContent`](<../src/app/(tabs)/finance.tsx:84>)). Следствие: **миграция и правки схемы не нужны** (§4, п. 3).

6. **Оба ряда считаются из одного чтения.** `loadProfitSeries` и `loadSeries` используют один и тот же [`readFinanceInputs()`](../src/features/finance/service.ts:210); второй доступ к базе ради графика не создаётся. Это согласуется с приёмом «store читает вход домена и передаёт его домену» ([`store.ts`](../src/features/finance/store.ts:10)).

7. **Отрицательная прибыль не прячется.** Месяц-убыток даёт отрицательную точку: и модель точки, и график обязаны её показать (правило §3.4 для чистой прибыли, [`tax.ts`](../src/domain/tax.ts:233)). Цвет столбца/подпись — по знаку.

8. **UI строится на runtime-теме EDIT-8.** Переключатель и обновлённый график используют [`useThemedStyles`](../src/ui/useThemedStyles.ts:1)/[`useTheme`](../src/ui/ThemeProvider.tsx:1) и примитивы [`src/ui/`](../src/ui/), без прямых импортов `palette` — как требует реестр ([UI-REVAMP](UI-REVAMP.md:26)).

---

## 3. Контракты: домен (разложение месячного ряда прибыли)

Живёт в [`src/domain/finance.ts`](../src/domain/finance.ts:1) рядом с `monthlyRevenueSeries` (у месяца есть поведение, а правило `domain → data` не разворачивается). Модуль остаётся чистым: ни React, ни базы.

### 3.1. Новый тип точки

```ts
/** Точка ряда чистой прибыли: месяц и его разложение. */
export interface MonthlyProfitPoint {
  /** Первое число месяца, YYYY-MM-01. */
  month: DateOnly;
  /**
   * Чистая прибыль месяца, копейки. Может быть отрицательной —
   * месяц-убыток показывается, а не приводится к нулю (§3.4 tax.ts).
   */
  profit: Kopecks;
  /**
   * Полное разложение месяца (paid, cost, expenses, tax, netProfit, marginPercent).
   * Задел для EDIT-13: пирог разложения берёт те же составляющие.
   */
  breakdown: ProfitBreakdown;
}
```

### 3.2. Функция разложения — обёртка над `financeSummary()`

Ключевое требование: **месячный ряд прибыли — это тот же `financeSummary()`, разложенный по месяцам**. Поэтому вводится не формула, а **разбиение входа**:

```ts
/**
 * Разбивает вход финансов по месяцам периода и для каждого месяца считает
 * обычную сводку тем же financeSummary(). Возвращает ряд чистой прибыли.
 *
 * Ни одна финансовая формула здесь не повторяется: месяцы получают подмножество
 * уже готового входа домена (значения копеек, категории, снимки себестоимости),
 * а прибыль считает calculateNetProfit() внутри financeSummary().
 */
export function monthlyProfitSeries(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): MonthlyProfitPoint[];
```

Вход `FinanceSummaryInputWithMonthSource` — расширение существующего [`FinanceSummaryInput`](../src/domain/finance.ts:595) ровно двумя «источниками месяцев», которых сейчас в нём нет:

- **себестоимость по заказам** — `cost` в текущем `FinanceSummaryInput` приходит одной суммой ([`service.ts`](../src/features/finance/service.ts:186)); для разложения по месяцам нужна себестоимость **каждого** заказа (`Record<string, Kopecks>` из `detail.costSnapshot`, [`service.ts`](../src/features/finance/service.ts:117));
- **расходы с датой** — `ExpenseLike` не содержит даты ([`finance.ts`](../src/domain/finance.ts:224)); для разложения нужен месяц расхода, а он есть в модели чтения [`ExpenseView.date`](../src/data/repositories/expenses.ts:43).

Алгоритм (детерминированный, покрывается Node-тестом):

1. первый/последний месяц берутся как в ряду выручки — [`startOfMonthDateOnly(period.from)` / `startOfMonthDateOnly(period.to)`](../src/domain/finance.ts:560) и итерация [`addMonthsToDateOnly`](../src/domain/finance.ts:564); месяцы без данных дают точку с нулём (как §3.3 ряда выручки), а не пропуск;
2. для каждого месяца `M` собирается подмножество **того же входа**:
   - `orders` — заказы, у которых месяц привязки по базе равен `M` (для `due_date` — месяц `order.dueDate`; для `payment_date` — месяц `order.paidOn`, [`finance.ts`](../src/domain/finance.ts:571)). Отбор — доменным [`isFinanceCountedOrder()`](../src/domain/finance.ts:248) (отменённые исключаются);
   - `cost` — сумма себестоимости именно этих заказов;
   - `expenses` — расходы, чья `date` попадает в `M` (тем же [`isWithinPeriod`](../src/domain/finance.ts:159) по границам месяца);
   - `payments` — **передаются целиком**: [`summarizeRevenue()`](../src/domain/finance.ts:304) и [`taxableIncomeFor()`](../src/domain/finance.ts:676) внутри `financeSummary()` сами отбирают выплаты по базе и границам месяца, поэтому «получено» и налог месяца считаются теми же правилами, что и для любого периода;
   - `taxSettings` / `taxInNetProfit` — без изменений;
3. для месяца вызывается **существующий** [`financeSummary()`](../src/domain/finance.ts:639); из результата берётся `profit` (тип [`ProfitBreakdown`](../src/domain/tax.ts:215)) — его `netProfit` становится точкой ряда. `breakdown` сохраняется целиком ради EDIT-13.

Так месячная прибыль получается **той же единственной формулой**: `financeSummary` → `calculateNetProfit`.

### 3.3. Единый источник данных для EDIT-13

Разбиение по месяцам оформляется **отдельной чистой функцией** — общий источник для графика прибыли и будущего пирога EDIT-13:

```ts
/**
 * Вход домена, разрезанный по месяцам: для каждого месяца — свой
 * FinanceSummaryInput. Один источник финансовых данных, из которого
 * и ряд прибыли, и (задел) разложение для пирога EDIT-13.
 */
export function splitInputsByMonth(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): { month: DateOnly; input: FinanceSummaryInput }[];
```

`monthlyProfitSeries` реализуется **через** `splitInputsByMonth` (не содержит собственной группировки), поэтому EDIT-13 сможет переиспользовать ровно тот же ряд и структуру, а не собирать финансы заново.

### 3.4. Юнит-тесты домена (рядом с [`finance.test.ts`](../src/domain/__tests__/finance.test.ts:453))

- сумма месячных `netProfit` совпадает с `financeSummary()` за весь период **при `due_date`** (каждый заказ попадает в один месяц);
- месяцы без данных дают точку с нулём; `breakdown.netProfit` равен `profit` точки;
- месяц-убыток сохраняет отрицательное `netProfit`, а не ноль;
- при `payment_date` ряд строится по `paidOn` (тем же правилом, что [`monthlyRevenueSeries`](../src/domain/finance.ts:571));
- отменённый заказ не создаёт вклад ни в один месяц (регрессия к [`finance.test.ts`](../src/domain/__tests__/finance.test.ts:748));
- `monthlyRevenueSeries` и [`financeSummary()`](../src/domain/finance.ts:639) **не изменены** (регрессия): ряд выручки даёт прежние точки.

---

## 4. Контракты: сервис / стор / ключи / схема / миграция

### 4.1. Сервис: расширение `FinanceInputs` и построение ряда

В [`service.ts`](../src/features/finance/service.ts:54) `FinanceInputs` дополняется аддитивно, без ломки существующих полей:

```ts
export interface FinanceInputs {
  orders: FinanceOrder[];              // как сейчас
  payments: RevenuePayment[];          // как сейчас
  expenses: ExpenseLike[];             // как сейчас (для сводки)
  cost: Kopecks;                       // как сейчас (итог периода)
  taxSettings: TaxSettings;            // как сейчас
  taxInNetProfit: boolean;             // как сейчас
  /** НОВОЕ: себестоимость каждого заказа (снимок) — для разложения по месяцам. */
  costByOrder: Record<string, Kopecks>;
  /** НОВОЕ: расходы с датой — месяц расхода для разложения. */
  expenseRows: ExpenseView[];
}
```

`costByOrder` уже строится локально в [`assembleInputs()`](../src/features/finance/service.ts:172) — её остаётся **экспонировать наружу** (не писать второй сборки). `expenseRows` — те же строки, что приходят в `readFinanceInputs()` из [`service.expenses.list({ from, to })`](../src/features/finance/service.ts:223) до преобразования в `ExpenseLike` ([`service.ts`](../src/features/finance/service.ts:195)).

Новый метод сервиса:

```ts
/**
 * Месячный ряд прибыли за период: разложение того же входа финансов
 * по месяцам (financeSummary на каждый месяц). Никакой второй формулы.
 */
export function profitSeriesFromInputs(
  inputs: FinanceInputs,
  period: FinancePeriod,
  basis: RevenueBasis,
): MonthlyProfitPoint[];
```

Он лишь адаптирует `FinanceInputs` к входу домена (`FinanceSummaryInputWithMonthSource`) и вызывает [`monthlyProfitSeries()`](../src/domain/finance.ts:1) (§3.2). Себестоимость, выручка и налог НЕ считаются на уровне сервиса — расчёт целиком в домене (принцип [`service.ts`](../src/features/finance/service.ts:11)).

### 4.2. Стор и ключи

- **keys** ([`keys.ts`](../src/features/finance/keys.ts:72)): рядом с [`financeSeriesKey`](../src/features/finance/keys.ts:73) добавляется `financeProfitSeriesKey(period, basis)` — под тем же [`FINANCE_SERIES_PREFIX`](../src/features/finance/keys.ts:34), чтобы инвалидация ряда покрывала обе выборки;
- **store** ([`store.ts`](../src/features/finance/store.ts:87)): в состояние добавляется `profitSeries: Record<string, MonthlyProfitPoint[]>`; в действия ([`FinanceStoreActions`](../src/features/finance/store.ts:103)) — `loadProfitSeries(period, basis, options)`. Реализация — по образцу [`loadSeries`](../src/features/finance/store.ts:222): один [`readFinanceInputs()`](../src/features/finance/service.ts:210), затем `profitSeriesFromInputs(...)`; запись через общий `run(...)` и `skip(...)` для дедупликации и защиты от гонки ревизии;
- **инвалидация не расширяется**: конфликты уже покрыты — запись заказа/платежа ([`invalidateOrderWrites`](../src/features/finance/store.ts:365)) и мутации расходов ([`invalidateExpenseWrite`](../src/features/finance/store.ts:319)) метят `FINANCE_PREFIX`/`FINANCE_SERIES_PREFIX`, что включает новый ключ;
- **hooks** ([`hooks.ts`](../src/features/finance/hooks.ts:99)): `useProfitSeries(period, basis)` — точная копия [`useRevenueSeries`](../src/features/finance/hooks.ts:99) на новом ключе/действии (жизненный цикл React: `useEffect` load, перечитывание по `isStale`, `reload`).

### 4.3. Схема / миграция

**Миграция НЕ требуется.** Обоснование:

- переключатель «Выручка / Прибыль» — состояние экрана, не настройка (§2, п. 5): нового ключа в реестре настроек нет, схема [`settings`](../src/data/settings.ts:46) не меняется;
- ряд прибыли — производное представление тех же колонок (`orders.due_date`, `orders.status`, `order_items`/`orders.cost_snapshot`, [`payments.paid_at`](../src/features/finance/service.ts:84), [`expenses.date`](../src/data/repositories/expenses.ts:43)); ни новых таблиц, ни колонок, ни индексов;
- `costByOrder`/`expenseRows` — поля **входа домена в памяти**, не колонки БД.

Следствие: `bundle.generated.ts` не меняется, миграционные тесты не создаются, существующие остаются зелёными ([`migrations.test.ts`](../src/data/__tests__/migrations.test.ts:1)). Если ревью (§5) впоследствии потребует сохранять выбор режима графика между сессиями — это будет **отдельная** правка с ключом настройки (тогда — без миграции, по образцу [`calendar_significant_dates_enabled`](../src/data/settings.ts:232)/[`reason_suggestions_enabled`](../src/data/settings.ts:106)); в объём EDIT-12 это не входит.

---

## 5. Развилка: поведение себестоимости при базе `payment_date`

Спецификация **не решает** односторонне, как ведёт себя себестоимость (снимок `orders.cost_snapshot`) при базе выручки `payment_date`. Точка решения — **ревью заказчиком** (§10). Ниже оба варианта, влияние на месячный ряд прибыли, согласованность с выручкой и границы периодов.

Текущая фактическая привязка заказа к месяцу: [`finance.ts`](../src/domain/finance.ts:571) — при `payment_date` используется `order.paidOn` (календарная дата **последней** полученной оплаты, [`service.ts`](../src/features/finance/service.ts:89)); при `due_date` — `order.dueDate`. Себестоимость периода сейчас берётся **агрегатом по отобранным заказам** ([`service.ts`](../src/features/finance/service.ts:186)), без привязки к месяцу.

### Вариант 1 — себестоимость «уходит» в месяц оплаты (следует за базой выручки)

Себестоимость заказа попадает в тот же месяц, по которому заказ попал в ряд (при `payment_date` — месяц `paidOn`).

- **Влияние на месячный ряд прибыли:** выручка и себестоимость заказа оказываются **в одном месяце** → чистая прибыль месяца читается как связная история «заработали и потратили». Столбцы графика прибыли корректны попарно с графиком выручки.
- **Согласованность с выручкой (по `revenue_basis`):** полная — оба ряда используют **одно и то же** правило месяца заказа ([`finance.ts`](../src/domain/finance.ts:571)), расхождение между режимами графика отсутствует.
- **Последствия для итогов и границ периодов:** заказ, выданный в ноябре, но оплаченный в декабре, целиком относится к декабрю — и выручкой, и себестоимостью. Ряд прибыли за год в сумме сходится с годовой прибылью **лучше**, чем в варианте 2 (нет «осиротевшей» себестоимости в месяце без выручки).
- **Ограничение (общее для обоих вариантов, не решается здесь):** `paidOn` — дата **последней** оплаты, поэтому заказ с оплатами в разных месяцах целиком привязывается к месяцу последней оплаты; налог же внутри `financeSummary` кассовый ([`taxableIncomeFor`](../src/domain/finance.ts:676)) и может попасть в другой месяц. Это существующее поведение домена; месячный ряд его **не переопределяет**, а лишь раскладывает.

### Вариант 2 — себестоимость фиксируется по месяцу выдачи заказа (всегда `due_date`)

Себестоимость заказа относится к месяцу `dueDate` независимо от базы выручки.

- **Влияние на месячный ряд прибыли:** месяц оплаты показывает выручку **без** себестоимости (завышенная прибыль), а месяц выдачи — себестоимость **без** выручки (убыток). График прибыли расходится с графиком выручки и даёт визуально нереалистичные всплески.
- **Согласованность с выручкой (по `revenue_basis`):** нарушена: при `payment_date` выручка идёт по оплате, а себестоимость — по сроку; две подсистемы перестают складываться в один месяц.
- **Последствия для итогов и границ периодов:** сумма месячных прибылей может заметно отличаться от прибыли за весь период, если выдача и оплата попадают в разные границы (месяц/год) — «перекос» на стыках. Это усложняет сверку месячных точек с итогом сводки.

### Рекомендация

**Вариант 1 (себестоимость следует за базой выручки).** Обоснование: месячный ряд прибыли обязан быть согласован с рядом выручки по той же `revenue_basis` (решение №2, §2), иначе переключатель «Выручка / Прибыль» показывает две несовместимые картинки; кроме того, вариант 1 даёт лучшую сверку суммы месяцев с периодом. Вариант 2 оставляет себестоимость «в месяце выдачи», что при `payment_date` рождает месяцы с выручкой без затрат и наоборот.

**Точка решения — ревью заказчиком** (§10, п. 1). Ветка фиксируется в спецификации реализации; при выборе варианта 1 дополнительной арифметики не требуется (месяц заказа уже определён [`finance.ts`](../src/domain/finance.ts:571)) — при выборе варианта 2 потребуется **вторая** привязка месяца (по `dueDate`) рядом с базовой, что следует реализовать явной чистой функцией, чтобы не раздваивать правило незаметно.

---

## 6. Изменения UI

### 6.1. Чистая модель точки ряда прибыли в [`financeView.ts`](../src/features/finance/financeView.ts:256)

По образцу [`revenueChartPoints()`](../src/features/finance/financeView.ts:256) добавляется модель точки прибыли:

```ts
/** Точка графика прибыли в рублях: значение и подписи (может быть отрицательной). */
export interface ProfitChartPoint {
  month: DateOnly;
  profit: Kopecks;      // как пришёл из домена (знак сохраняем)
  value: number;        // рубли для BarChart — та же единица столбца, что у выручки
  label: string;
  accessibilityLabel: string; // «Декабрь 2026: 12 000 ₽» или «Декабрь 2026: −3 000 ₽»
}

export function profitChartPoints(points: readonly MonthlyProfitPoint[]): ProfitChartPoint[];
```

Правила (не переопределяют домен): значения в рублях — [`kopecksToRubles()`](../src/domain/money.ts:48) (как у выручки); подпись месяца — существующий [`monthShortLabel()`](../src/features/finance/financeView.ts:267); полная подпись — [`formatMonthTitle`](../src/lib/dates.ts:1) + [`formatKopecks`](../src/domain/money.ts:85) (со знаком «−» для убытка). Максимум шкалы и наличие данных — существующие [`chartMaxValue`](../src/features/finance/financeView.ts:273)/[`hasRevenue`](../src/features/finance/financeView.ts:278), обобщённые на новый ряд (либо их аналоги для прибыли, чтобы не менять поведение выручки).

### 6.2. Переключатель «Выручка / Прибыль» в [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:41)

- компонент принимает **оба ряда** (`points` для выручки и `profitPoints` для прибыли) и текущий режим; режим — контролируемый проп из экрана, чтобы выбор принадлежал экрану (§2, п. 5), а компонент остался презентационным;
- переключатель — существующий примитив [`Chip`](../src/ui/Chip.tsx:1) в паре `Выручка` / `Прибыль` (как пары чипов в [`PeriodSelector`](../src/features/finance/components/PeriodSelector.tsx:56) и в профиле [`profile.tsx`](../src/app/profile.tsx:417)); `accessibilityRole="radiogroup"`, `accessibilityLabel="Показатель графика"`;
- заголовок блока меняется по режиму: «Выручка по месяцам» / «Прибыль по месяцам» (сейчас захардкожен — [`RevenueChart.tsx`](../src/features/finance/components/RevenueChart.tsx:71));
- данные `BarChart` берутся из выбранного ряда; цвет столбца — от runtime-палитры ([`theme.palette.caramel`](../src/features/finance/components/RevenueChart.tsx:66)); для убыточной точки допустим `danger`-тон, если он есть в палитре ([`ThemeProvider`](../src/ui/ThemeProvider.tsx:1)) — иначе единый цвет, знак виден в подписи и легенде;
- пустое состояние ([`EmptyState`](../src/features/finance/components/RevenueChart.tsx:52)) показывается, когда в **выбранном** ряду нет ненулевых точек; его текст/CTA меняются по режиму;
- легенда под графиком ([`RevenueChart.tsx`](../src/features/finance/components/RevenueChart.tsx:97)) перечисляет подписи выбранного ряда (для прибыли — со знаком);
- зона нажатия чипов ≥ 44 pt, доступность — как у существующих чипов.

### 6.3. Подключение на экране [`finance.tsx`](<../src/app/(tabs)/finance.tsx:218>)

В [`FinanceContent`](<../src/app/(tabs)/finance.tsx:77>) добавляется `useProfitSeries(period, basis)` (рядом с [`useRevenueSeries`](<../src/app/(tabs)/finance.tsx:100>)) и состояние режима графика (`useState<'revenue' | 'profit'>('revenue')`, как `kind`/`anchor` [там же](<../src/app/(tabs)/finance.tsx:84>)). Оба ряда передаются в [`RevenueChart`](<../src/app/(tabs)/finance.tsx:218>); режим и сеттер пробрасываются пропсами. Экран по-прежнему **ничего не считает** — только связывает хук и компонент ([принцип экрана](<../src/app/(tabs)/finance.tsx:6>)).

### 6.4. Тема

Всё в §6.1–6.3 — на runtime-теме EDIT-8: [`useThemedStyles`](../src/ui/useThemedStyles.ts:1)/[`useTheme`](../src/ui/ThemeProvider.tsx:1), без прямых импортов `palette`, стили — фабрика `createStyles(theme)` (как уже сделано в [`RevenueChart.tsx`](../src/features/finance/components/RevenueChart.tsx:109)).

---

## 7. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Домен | [`src/domain/__tests__/finance.test.ts`](../src/domain/__tests__/finance.test.ts:453) | `monthlyProfitSeries` и `splitInputsByMonth`: месяцы без данных = ноль; сумма месяцев = итог периода при `due_date`; убыток сохраняет знак; `breakdown.netProfit === profit`; `payment_date` привязывает по `paidOn`; отменённый заказ вне вклада; **регрессия** — `monthlyRevenueSeries`/`financeSummary` не изменены |
| Сервис | [`src/features/finance/__tests__/service.test.ts`](../src/features/finance/__tests__/service.test.ts:1) | `readFinanceInputs` возвращает `costByOrder` и `expenseRows` (даты расходов сохранены); `profitSeriesFromInputs` не считает арифметику сам — вызывает домен; себестоимость/расходы/налог распределяются по месяцам согласованно |
| Стор | [`src/features/finance/__tests__/store.test.ts`](../src/features/finance/__tests__/store.test.ts:82) | `loadProfitSeries` кэширует по ключу `finance|series|…|profit`; запись заказа/платежа/расхода метит ряд прибыли `stale`; `dataRevision` растёт; ошибка чтения не меняет кэш |
| Ключи | [`src/features/finance/__tests__/keys.test.ts`](../src/features/finance/__tests__/keys.test.ts:1) | новый ключ прибыли под [`FINANCE_SERIES_PREFIX`](../src/features/finance/keys.ts:34); канонизация периода и включение базы (как у [`financeSeriesKey`](../src/features/finance/keys.ts:73)) |
| Модель | [`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) | `profitChartPoints`: рубли из копеек, подписи со знаком убытка, `accessibilityLabel`; пустой ряд → пустое состояние |

Правило проекта: тесты не подменяют SQL независимой копией запросов — интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде [`node-sqlite`](../src/data/__tests__/support/node-sqlite.ts:1).

---

## 8. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` ([`package.json`](../package.json:21)). Каждая под-фаза завершается зелёным `npm run check`.

**Миграционные тесты не требуются:** схема и настройки не меняются, новый ключ настройки не добавляется, `bundle.generated.ts` не пересобирается (§4.3). Существующие миграционные тесты ([`migrations.test.ts`](../src/data/__tests__/migrations.test.ts:1), [`migration-integrity.test.ts`](../src/data/__tests__/migration-integrity.test.ts:1)) остаются зелёными как регрессия.

---

## 9. Критерии приёмки

- [ ] Ряд прибыли описан и построен **без второй формулы**: месяцы получают подмножество того же входа, прибыль считает [`calculateNetProfit()`](../src/domain/tax.ts:238) через [`financeSummary()`](../src/domain/finance.ts:639); дублирующей арифметики в сервисе/сторе/UI нет.
- [ ] Месячный ряд прибыли — это [`splitInputsByMonth`](../src/domain/finance.ts:1) над общим входом финансов; `monthlyProfitSeries` реализован через него; EDIT-13 сможет переиспользовать тот же ряд/структуру (§3.3).
- [ ] Развилка о себестоимости при `payment_date` **оформлена** (§5): оба варианта описаны; дана рекомендация (вариант 1); точка решения — ревью заказчиком; в спецификации реализации ветка зафиксирована.
- [ ] База прибыли = существующая настройка [`revenue_basis`](../src/data/settings.ts:240) (дефолт [`due_date`](../src/data/settings.ts:242)); отдельная настройка базы прибыли не вводится; месяц заказа определяется тем же правилом, что и у выручки ([`finance.ts`](../src/domain/finance.ts:571)).
- [ ] Переключатель «Выручка / Прибыль» работает в [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:41); заголовок, данные, пустое состояние и легенда следуют выбранному режиму; выбор — состояние экрана ([`finance.tsx`](<../src/app/(tabs)/finance.tsx:84>)).
- [ ] Отрицательная прибыль месяца показывается (знак в подписи/легенде), а не приводится к нулю.
- [ ] Ряд прибыли согласован с рядом выручки по `revenue_basis`: смена базы в профиле ([`profile.tsx`](../src/app/profile.tsx:417)) пересчитывает оба ряда; ключ ряда включает базу и период.
- [ ] `readFinanceInputs` отдаёт `costByOrder` и `expenseRows`; второй доступ к базе ради графика не создаётся (оба ряда — из одного чтения).
- [ ] Новый ряд кэшируется под [`FINANCE_SERIES_PREFIX`](../src/features/finance/keys.ts:34) и устаревает от записи заказа/платежа/расхода ([`invalidateOrderWrites`](../src/features/finance/store.ts:365), [`invalidateExpenseWrite`](../src/features/finance/store.ts:319)).
- [ ] Новые UI-компоненты построены на runtime-теме EDIT-8 ([`useThemedStyles`](../src/ui/useThemedStyles.ts:1)/[`useTheme`](../src/ui/ThemeProvider.tsx:1)), без прямых импортов `palette` (§2, п. 8).
- [ ] **Миграция не создаётся**, `bundle.generated.ts` не меняется, ключи настроек не добавляются (§4.3); существующие миграционные тесты зелёные.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты этапов 1–6 и правок EDIT-6…EDIT-11 остаются зелёными.
- [ ] Ручной прогон Android: на графике за год переключение «Выручка → Прибыль» показывает прибыль по месяцам; столбцы согласованы со сводкой; месяц-убыток виден; смена базы выручки в профиле перестраивает оба ряда.

---

## 10. Точка решения (ревью заказчиком)

1. **Поведение себестоимости при `payment_date`** (§5): **вариант 1** — себестоимость следует за базой выручки (рекомендовано) / **вариант 2** — фиксируется по месяцу выдачи. Определяет привязку месяца для `cost_snapshot`.
2. **Режим графика по умолчанию** при открытии экрана: «Выручка» (рекомендовано — сохраняет текущее поведение) / «Прибыль».
3. **Цвет столбцов прибыли**: единый `caramel` (как у выручки) / `danger`-тон для убыточных месяцев (зависит от наличия тона в палитре темы).

---

## 11. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Реестр [UI-REVAMP](UI-REVAMP.md:30) держит строку `EDIT-12` со статусом «не начата» — при фиксации спецификации статус меняется на «спецификация готова»; сама строка и запись §8 ([UI-REVAMP](UI-REVAMP.md:31), EDIT-13) **не удаляются**. Задел совместимости (§3.3) раскрывает связь с EDIT-13, но EDIT-13 не переоткрывается.
- Существующее поведение ряда выручки и блока «Чистая прибыль» ([`profitLines`](../src/features/finance/financeView.ts:453)) **не пересматривается**: график расширяется аддитивно, вторая формула не вводится.
- Если ревью выберет **вариант 2** развилки (§5), пометку о пересмотре получит привязка месяца заказа: комментарий [`finance.ts`](../src/domain/finance.ts:571) и логика [`monthlyRevenueSeries`](../src/domain/finance.ts:555) приобретут сноску «пересмотрено правкой №7 EDIT-12 (себестоимость по `dueDate`)» без удаления текста. Вариант **1** таких пересмотров не порождает.
- **ПЕРЕСМОТР ПОДАЧИ (EDIT-30, 2026-12-26).** Правка №3 третьего пакета [EDIT-30](EDIT-30-MY-INCOME.md:1) **пересматривает подачу** этого блока: переключатель-режим `revenue|profit` на чипах ([`RevenueChart.tsx:95`](../src/features/finance/components/RevenueChart.tsx:95)) и два раздельных ключа графика заменяются **единой диаграммой** (два столбца на месяц) и периодо-независимым рядом «доход». **Решения EDIT-12 сохраняются и не отменяются** (месячный ряд прибыли через [`splitInputsByMonth`](../src/domain/finance.ts:719)/[`financeSummary`](../src/domain/finance.ts:987) — без второй формулы; база [`revenue_basis`](../src/data/settings.ts:1); убыток со знаком) — они остаются источником. Ряд прибыли и его домен не переписываются; `monthlyRevenueSeries`/`monthlyProfitSeries`/`loadSeries`/`loadProfitSeries`/`useRevenueSeries`/`useProfitSeries` сохраняются как публичный API. Завершённые пункты EDIT-12 **не удаляются** — см. §11 спец. [EDIT-30](EDIT-30-MY-INCOME.md:364).

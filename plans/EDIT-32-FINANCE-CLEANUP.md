# Правка №3 пакета. Финансы: заголовок «Финансы» сверху и чистка блоков

> Спецификация правки `EDIT-32` третьего пакета UI-REVAMP (строка реестра [`plans/UI-REVAMP.md`](UI-REVAMP.md:70)). Развивает экран «Финансы» [этапа 5](STAGE-5-FINANCE.md) (фаза 5.4, §7.2) и **уточняет подачу** блоков после `EDIT-30` (график) и `EDIT-31` (топ изделий). Ниже — границы, решения, контракты и приёмка, **не реализация**.

> **Статус: готова** (цикл завершён; объём — **заголовок «Финансы» + чистка блоков**; блок «Период» **вынесен** в `EDIT-38`). Дата: 2026-12-26. Цель: вынести заголовок **«Финансы»** в фиксированную шапку (как у других таб-экранов), убрать подзаголовок «Сколько заработали…»; убрать раздел «День-опора периода» (опора по умолчанию — **сегодня**, день выбирается кликом по строке периода), добавить **стрелки листания** недель/месяцев/годов у строки актуального периода и **календарь с двумя вкладками** «Начало/Конец» для произвольного периода; в «Сводке» оставить подсказку только у строки «Получено»; в «Налоге НПД» сделать процент **динамическим** (из настроек, с учётом `EDIT-28`); в «Расходах периода» убрать текст-подсказку под заголовком.
>
> **Завершение цикла (2026-12-26).** Реализовано в режиме **Сode ui**: заголовок «Финансы» — в фиксированной шапке над `ScrollView`; подзаголовок «Сколько заработали…» и стиль `subtitle` удалены; ветка «Данные недоступны» приведена к тому же виду; «Сводка» — фраза «Изделия и доставка показаны отдельно» убрана, `hint` оставлен **только** у строки `paid`; «Налог НПД» — подписи динамические из [`TaxBreakdown.rates`](../src/domain/tax.ts:114) при `mode === 'npd'`, процент не выводится при `mode === 'none'`; «Расходы периода» — текст «Включая затраты…» убран; тесты представления обновлены. **Визуальный гейт (Правило 8) пройден заказчиком отдельным шагом.** Проверки: `npx tsc --noEmit` — 0, `npx expo lint` — 0, `npm test` — **87 suites / 1617 tests passed**. **Пересмотр:** блок «Период» в ходе гейта **выведен из объёма `EDIT-32`** и оформлен отдельной задачей `EDIT-38` ([`plans/EDIT-38-PERIOD-CALENDAR.md`](EDIT-38-PERIOD-CALENDAR.md:1)) — в объёме `EDIT-32` он **не реализовывался** (исходные формулировки сохранены как история, см. §8).

> **Связи.** Задание — [`plans/TASK-UI-REVAMP-3.md`](TASK-UI-REVAMP-3.md:246) §5 «EDIT-32», §7 (открытые вопросы). Образец календаря с двумя вкладками — [`plans/EDIT-17-ORDERS-FILTERS.md`](EDIT-17-ORDERS-FILTERS.md:1) и его реализация [`PeriodPickerSheet.tsx`](../src/features/orders/components/PeriodPickerSheet.tsx:1). Доступность ставок НПД из настроек подтверждена `EDIT-28` (ставки уже приходят в [`TaxBreakdown.rates`](../src/domain/tax.ts:114)). Реестр и «Правила работы» (Правило 8 — визуальный гейт, Правило 9 — одна спецификация на вызов архитектора) — [`plans/UI-REVAMP.md`](UI-REVAMP.md:6).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go; только после подтверждения выполняются проверки (§6).

> **Не переоткрывает завершённые циклы.** Правка **не трогает** график «Мои доходы» (`EDIT-30` — завершён), топ изделий (`EDIT-31` — завершён), реактивность настроек НПД (`EDIT-28` — завершена) и экспорт (`EDIT-33`). Формулы налога/прибыли/выручки не пересматриваются. Правка касается **только подачи** блоков «Период», «Сводка», «Налог НПД», «Расходы периода» и строки заголовка экрана.

---

## 1. Границы и цель (in scope / out of scope)

**Сквозной сценарий.** Кондитер открывает «Финансы». Сверху — неподвижный заголовок **«Финансы»** (без строки «Сколько заработали…»). В блоке «Период» больше нет формы «День-опора периода»: опора по умолчанию — **сегодня**; строка актуального периода кликабельна и открывает календарь-лист; при режимах «Неделя/Месяц/Год» у этой строки появляются **стрелки листания** (недели/месяцы/годы); для произвольного периода календарь открывается **с двумя вкладками** «Начало/Конец». В «Сводке» под пунктами доходов остаётся **одна** подсказка — у «Получено». В блоке «Налог НПД» процент в подписи **соответствует настройкам** (и не показывается, когда налог выключен). В «Расходах периода» текст «Включая затраты…» убран.

**Текущее состояние (проверено по коду):**

- заголовок «Финансы» ([`finance.tsx:176`](<../src/app/(tabs)/finance.tsx:176>)) и подзаголовок «Сколько заработали…» ([`finance.tsx:179`](<../src/app/(tabs)/finance.tsx:179>)) лежат **внутри** `ScrollView` ([`finance.tsx:175`](<../src/app/(tabs)/finance.tsx:175>)) и уезжают при прокрутке; стиль `subtitle` — [`finance.tsx:296`](<../src/app/(tabs)/finance.tsx:296>);
- `PeriodSelector` — ряд чипов [`FINANCE_PERIOD_OPTIONS`](../src/features/finance/financeView.ts:64), строка периода [`periodRangeLabel()`](../src/features/finance/financeView.ts:84) ([`PeriodSelector.tsx:68`](../src/features/finance/components/PeriodSelector.tsx:68)) и **раздел «День-опора периода»** — [`DatePicker`](../src/ui/DatePicker.tsx:1) с `label="День-опора периода"` ([`PeriodSelector.tsx:90`](../src/features/finance/components/PeriodSelector.tsx:90)) и подсказкой «От этого дня считаются границы недели, месяца и года.» ([`PeriodSelector.tsx:98`](../src/features/finance/components/PeriodSelector.tsx:98)); поля дат для `custom` — [`PeriodSelector.tsx:70`](../src/features/finance/components/PeriodSelector.tsx:70);
- опора уже инициализируется сегодняшним днём: `useState<DateOnly>(today)` ([`finance.tsx:86`](<../src/app/(tabs)/finance.tsx:86>)), границы считает домен [`normalizePeriod()`](../src/domain/finance.ts:123);
- «Сводка» — подсказка-шапка «Период считается {basisLabel}. Изделия и доставка показаны отдельно.» ([`SummaryBlock.tsx:31`](../src/features/finance/components/SummaryBlock.tsx:31)); строки — [`summaryLines()`](../src/features/finance/financeView.ts:205), у **каждой** строки заполнен `hint` ([`financeView.ts:205`](../src/features/finance/financeView.ts:205));
- «Налог НПД» — подписи баз [`taxLines()`](../src/features/finance/financeView.ts:969): `` `Получено от физлиц (${rates.individualPercent} %)` `` ([`financeView.ts:975`](../src/features/finance/financeView.ts:975)) и `` `…юрлиц (${rates.legalPercent} %)` `` ([`financeView.ts:982`](../src/features/finance/financeView.ts:982)); `rates` берётся из [`TaxBreakdown.rates`](../src/domain/tax.ts:114), который собирается из настроек [`tax_rate_individual`](../src/data/settings.ts:216)/[`tax_rate_legal`](../src/data/settings.ts:222) в [`service.ts:361`](../src/features/finance/service.ts:361);
- «Расходы периода» — текст «Включая затраты заказов (упаковка, декор)…» ([`ExpensesBlock.tsx:63`](../src/features/finance/components/ExpensesBlock.tsx:63)).

**Объём правки (in scope):** _Уточнение (2026-12-26): пункты про блок «Период» **вынесены** в `EDIT-38` (см. §8); исходный список сохраняется как история — в объёме `EDIT-32` эти пункты не реализовывались._

- **экран** ([`finance.tsx`](<../src/app/(tabs)/finance.tsx:1>)): заголовок «Финансы» — в фиксированную шапку над `ScrollView`; подзаголовок «Сколько заработали…» удаляется;
- **`PeriodSelector`** ([`PeriodSelector.tsx`](../src/features/finance/components/PeriodSelector.tsx:1)): убрать раздел «День-опора периода»; строка актуального периода становится кликабельной и (для недели/месяца/года) несёт стрелки листания; поля дат `custom` убираются из блока;
- **новый чистый хелпер представления** `shiftPeriodAnchor()` в [`financeView.ts`](../src/features/finance/financeView.ts:1) для шага опоры вперёд/назад (на день/неделю/месяц/год);
- **новый компонент-лист** `FinancePeriodSheet` (по образцу [`PeriodPickerSheet`](../src/features/orders/components/PeriodPickerSheet.tsx:1)): одиночный выбор дня-опоры и выбор диапазона с двумя вкладками;
- **`SummaryBlock`/`summaryLines()`**: убрать фразу «Изделия и доставка показаны отдельно»; оставить подсказку **только** у строки «Получено»;
- **`taxLines()`**: сделать процент динамическим (из `tax.rates`) и **не показывать** процент при `tax.mode === 'none'`;
- **`ExpensesBlock`** ([`ExpensesBlock.tsx`](../src/features/finance/components/ExpensesBlock.tsx:1)): удалить текст «Включая затраты заказов…»;
- **тесты представления** ([`financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1)): обновить под чистку.

**Вне объёма (out of scope):**

- **домен финансов/налога** ([`src/domain/finance.ts`](../src/domain/finance.ts:1), [`src/domain/tax.ts`](../src/domain/tax.ts:1)): формулы не пересматриваются («одна формула на понятие», TASK §4 п. 7); `normalizePeriod`/`calculateTax` уже дают всё нужное;
- **график «Мои доходы»** — `EDIT-30` (завершён); **топ изделий** — `EDIT-31` (завершён); **экспорт** — `EDIT-33`; **реактивность НПД** — `EDIT-28` (завершена);
- **ключи кэша/сервис/стор финансов** — не меняются (правка только подачи);
- **схема БД и миграции** — не меняются;
- **`PeriodPickerSheet` в «Заказах»** ([`PeriodPickerSheet.tsx`](../src/features/orders/components/PeriodPickerSheet.tsx:1)) — служит **образцом**, но не переиспользуется и не изменяется.

---

## 2. Ключевые решения и обоснования

1. **Заголовок «Финансы» — фиксированная шапка над прокруткой (не sticky-стиль внутри списка).** По образцу завершённых [`EDIT-15`](EDIT-15-TODAY-SCREEN.md:1)/[`EDIT-16`](EDIT-16-CALENDAR-SCREEN.md:1): заголовок выносится из `ScrollView` ([`finance.tsx:175`](<../src/app/(tabs)/finance.tsx:175>)) в отдельный `View` над ним с фоном `theme.palette.background` и нижней линией hairline. Это даёт «всегда сверху» без миганий при прокрутке. Ветка «Данные недоступны в этом режиме» ([`finance.tsx:59`](<../src/app/(tabs)/finance.tsx:59>)) приводится к тому же виду (заголовок — сверху).

2. **Подзаголовок «Сколько заработали…» удаляется.** Текст ([`finance.tsx:179`](<../src/app/(tabs)/finance.tsx:179>)) и стиль `subtitle` ([`finance.tsx:296`](<../src/app/(tabs)/finance.tsx:296>)) убираются: заголовок других таб-экранов идёт без поясняющей строки. Дополнительно это освобождает место под шапку.

3. **Раздел «День-опора периода» удаляется; опора по умолчанию — сегодня.** Опора уже инициализируется сегодняшним днём ([`finance.tsx:86`](<../src/app/(tabs)/finance.tsx:86>)), поэтому удаляется только **форма ввода** — [`DatePicker`](../src/ui/DatePicker.tsx:1) ([`PeriodSelector.tsx:90`](../src/features/finance/components/PeriodSelector.tsx:90)) и подсказка ([`PeriodSelector.tsx:98`](../src/features/finance/components/PeriodSelector.tsx:98)). Домен границ не меняется — [`normalizePeriod()`](../src/domain/finance.ts:123) принимает опору как и раньше.

4. **Строка актуального периода кликабельна и открывает календарь-лист.** Строка [`periodRangeLabel()`](../src/features/finance/financeView.ts:84) ([`PeriodSelector.tsx:68`](../src/features/finance/components/PeriodSelector.tsx:68)) делается нажимаемой и открывает собственный лист `FinancePeriodSheet` (решение 6). Для режимов `day/week/month/year` лист выбирает **день-опору**; выбор дня обновляет границы через существующий `onSelectAnchor`.

5. **Стрелки листания — только у «Неделя/Месяц/Год», сбоку от строки периода.** Требование задачи перечисляет стрелки именно для этих трёх режимов. Стрелка `‹`/`›` сдвигает опору на единицу режима. Шаг выполняет **чистый** хелпер `shiftPeriodAnchor()` (§3): день → ±1 день, неделя → ±7 дней, месяц → ±1 месяц, год → ±1 год — поверх существующих [`addDaysToDateOnly()`](../src/lib/dates.ts:80), [`addMonthsToDateOnly()`](../src/lib/dates.ts:108), [`addYearsToDateOnly()`](../src/lib/dates.ts:90) из [`src/lib/dates.ts`](../src/lib/dates.ts:1). **Новых доменных функций не требуется** — это чистая модель представления, отдельно тестируемая (прецедент [`financeView.ts`](../src/features/finance/financeView.ts:1): «правила экрана проверяются Node-тестами»). Для `day` и `custom` стрелок нет (день меняется календарём, диапазон — вкладками).

6. **Календарь-лист — новый `FinancePeriodSheet` по образцу «Заказов» (решение заказчика).** Собственный календарь внутри приложения, а не нативный [`DatePicker`](../src/ui/DatePicker.tsx:1). Два режима в одном компоненте:
   - **`single`** (для `day/week/month/year`): сетка без вкладок, клик по дню выбирает опору и закрывает лист;
   - **`range`** (для `custom`): две вкладки «Начало/Конец» — точная копия логики [`PeriodPickerSheet`](../src/features/orders/components/PeriodPickerSheet.tsx:1) (вкладки [`Chip`](../src/ui/Chip.tsx:1), переключение активной границы, подтверждение/сброс).
   Сетка переиспользует **доменные примитивы календаря** [`buildCalendarWeeks()`](../src/features/orders/calendar.ts:68) и [`shiftCalendarMonth()`](../src/features/orders/calendar.ts:88) — второй календарь не рисуется (тот же приём, что в [`PeriodPickerSheet`](../src/features/orders/components/PeriodPickerSheet.tsx:1)).

7. **Поля дат `custom` убираются из блока «Период».** [`DatePicker`](../src/ui/DatePicker.tsx:1) начала/конца ([`PeriodSelector.tsx:70`](../src/features/finance/components/PeriodSelector.tsx:70)) удаляются; выбор диапазона целиком переезжает в `FinancePeriodSheet` (режим `range`). Строка актуального периода **остаётся** (требование задачи).

8. **«Сводка»: убрать «Изделия и доставка показаны отдельно», оставить только подсказку у «Получено».** В шапке блока ([`SummaryBlock.tsx:31`](../src/features/finance/components/SummaryBlock.tsx:31)) остаётся первая фраза «Период считается {basisLabel}», второе предложение удаляется. В [`summaryLines()`](../src/features/finance/financeView.ts:205) поле `hint` сохраняется **только** у строки `paid` («Деньги, фактически принятые за период», [`financeView.ts:235`](../src/features/finance/financeView.ts:235)); у остальных строк `hint` не заполняется. Речь идёт именно о подсказках под пунктами **доходов** в «Сводке»; блоки налога/прибыли ([`profitLines()`](../src/features/finance/financeView.ts:1023)) не затрагиваются.

9. **«Налог НПД»: процент — динамический, из настроек; при выключенном налоге процент не показывается.** **Выбор варианта: динамический, а не удаление.** Обоснование:
   - **информация о применяемой ставке полезна** — пользователь видит, по какой ставке считается база, и может сверить с настройками; удаление процента делает подпись беднее;
   - **данные уже есть** — ставки приходят в [`TaxBreakdown.rates`](../src/domain/tax.ts:114), собираются из настроек [`tax_rate_individual`](../src/data/settings.ts:216)/[`tax_rate_legal`](../src/data/settings.ts:222) ([`service.ts:361`](../src/features/finance/service.ts:361)) и благодаря `EDIT-28` перечитываются реактивно; **новых доменных зависимостей и обращений к настройкам не требуется** (правка остаётся чисто UI);
   - **удаление процента проще только на вид**: оно тоже требовало бы правки подписи и тестов, но теряло бы смысл, поэтому динамический вариант предпочтительнее.
   Уточнение формата: при `tax.mode === 'npd'` подписи остаются «Получено от физлиц (N %)/…юрлиц (N %)» с числами из [`tax.rates`](../src/domain/tax.ts:114); при `tax.mode === 'none'` процент **не выводится** (налог справочный, ставка не применена) — подписи «Получено от флиц»/«Получено от юрлиц». Это убирает ложное впечатление работающего налога, когда режим выключен.

10. **«Расходы периода»: удаляется текст под заголовком.** [`ExpensesBlock.tsx:63`](../src/features/finance/components/ExpensesBlock.tsx:63) («Включая затраты заказов (упаковка, декор). Здесь вы добавляете только общие расходы…») убирается вместе со стилем `hint`, если он больше нигде в файле не используется. Остальная структура блока (категории, «Общие расходы периода», строки, кнопка, пустое состояние, примечание при нуле) сохраняется.

### Схема календаря-листа (решения 4–6)

```mermaid
flowchart TD
    A[Клик по строке актуального периода] --> B{Режим периода}
    B -->|day week month year| C[FinancePeriodSheet, режим single]
    B -->|custom| D[FinancePeriodSheet, режим range]
    C --> E[Сетка buildCalendarWeeks]
    E --> F[Выбор дня опоры, onSelectAnchor]
    D --> G[Вкладки Начало и Конец]
    G --> H[Сетка buildCalendarWeeks]
    H --> I[Выбор границ, onSelectFrom и onSelectTo]
```

---

## 3. Контракты

### 3.1. Чистая модель представления (без React, без БД)

Файл [`src/features/finance/financeView.ts`](../src/features/finance/financeView.ts:1). Никаких обращений к настройкам и домену налога — только существующие [`src/lib/dates.ts`](../src/lib/dates.ts:1).

**Новый хелпер шага опоры:**

```ts
/** Сдвиг опоры периода на одну единицу режима: день/неделя/месяц/год. */
export function shiftPeriodAnchor(
  anchor: DateOnly,
  kind: Extract<FinancePeriodKind, 'day' | 'week' | 'month' | 'year'>,
  direction: -1 | 1,
): DateOnly;
```

Правила шага:

| `kind`  | Шаг |
|---------|-----|
| `day`   | `addDaysToDateOnly(anchor, direction)` |
| `week`  | `addDaysToDateOnly(anchor, 7 * direction)` |
| `month` | `addMonthsToDateOnly(anchor, direction)` |
| `year`  | `addYearsToDateOnly(anchor, direction)` |

Для `'custom'` функция не вызывается (тип параметра этого не допускает). Возврат — всегда корректный `DateOnly`.

**Изменение существующего контракта `summaryLines()`** ([`financeView.ts:205`](../src/features/finance/financeView.ts:205)): у строк, кроме `paid`, поле `hint` **не заполняется**. Ключи, подписи, значения, тон — не меняются.

**Изменение существующего контракта `taxLines()`** ([`financeView.ts:969`](../src/features/finance/financeView.ts:969)):

- `base-individual`: при `mode === 'npd'` — `` `Получено от физлиц (${rates.individualPercent} %)` ``, иначе — `'Получено от физлиц'`;
- `base-legal`: при `mode === 'npd'` — `` `Получено от юрлиц (${rates.legalPercent} %)` ``, иначе — `'Получено от юрлиц'`;
- ключи (`base-individual`, `base-legal`, `tax-individual`, `tax-legal`, `tax-total`), значения и тон — **не меняются**; подсказки (`hint`) баз остаются.

### 3.2. Пропсы `PeriodSelector` (изменённые)

Файл [`src/features/finance/components/PeriodSelector.tsx`](../src/features/finance/components/PeriodSelector.tsx:1).

- **Добавляется** `onShiftAnchor: (direction: -1 | 1) => void` — экран вычисляет новый день (через `shiftPeriodAnchor`) или компонент вызывает `onSelectAnchor(shiftPeriodAnchor(...))`. Выбор — за реализацией; спецификация рекомендует **второй вариант** (компонент презентационный, хелпер чистый): стрелка вызывает `onSelectAnchor(shiftPeriodAnchor(anchor, kind, direction))`. Тогда новый проп **не нужен**, меняется только разметка.
- **Сохраняются** `kind`, `period`, `anchor`, `busy`, `onSelectKind`, `onSelectAnchor`, `onSelectFrom`, `onSelectTo`.
- **Добавляется** `isSheetOpen?: boolean` + `onOpenSheet?: () => void` — если лист держит экран. Альтернатива: лист монтируется внутри `PeriodSelector`; тогда новых пропсов нет, а `onSelectFrom`/`onSelectTo` вызываются из листа. **Рекомендация:** лист монтируется внутри `PeriodSelector` (меньше пропсов, вся подача периода в одном месте).

### 3.3. Компонент `FinancePeriodSheet`

Файл `src/features/finance/components/FinancePeriodSheet.tsx` (новый).

```ts
export type FinancePeriodSheetProps = {
  visible: boolean;
  mode: 'single' | 'range';
  /** Для mode='single': текущая опора. */
  anchor: DateOnly;
  /** Для mode='range': текущие границы. */
  from: DateOnly;
  to: DateOnly;
  onClose: () => void;
  /** Для mode='single': выбранный день опоры. */
  onPickSingle: (date: DateOnly) => void;
  /** Для mode='range': подтверждённые границы. */
  onConfirmRange: (from: DateOnly, to: DateOnly) => void;
};
```

Поведение:

- `single`: заголовок «День», сетка месяца (переключение месяца стрелками `‹ ›`), клик по дню → `onPickSingle(date)` + `onClose()`;
- `range`: точная копия [`PeriodPickerSheet`](../src/features/orders/components/PeriodPickerSheet.tsx:1) — вкладки «Начало/Конец» ([`Chip`](../src/ui/Chip.tsx:1)), после выбора «Начало» активной становится «Конец», кнопки «Сбросить»/«Готово», проверка порядка — [`periodError()`](../src/features/orders/ordersList.ts:134) (или эквивалент; второй модели диапазона не заводим);
- внутренний черновик — локальное состояние листа, инициализируется из пропсов при открытии (вложенный компонент по `key`) — приём [`PeriodPickerSheet.tsx:60`](../src/features/orders/components/PeriodPickerSheet.tsx:60);
- сетка — [`buildCalendarWeeks()`](../src/features/orders/calendar.ts:68)/[`shiftCalendarMonth()`](../src/features/orders/calendar.ts:88), обёртка — публичный [`Sheet`](../src/ui/Sheet.tsx:1).

### 3.4. Схема БД / миграции

**Не меняются.** В правке нет новых настроек, полей и таблиц. Миграции не создаются.

---

## 4. Изменения UI

### 4.1. `finance.tsx` — заголовок и строка

- Заголовок «Финансы» ([`finance.tsx:176`](<../src/app/(tabs)/finance.tsx:176>)) вынести из `ScrollView` ([`finance.tsx:175`](<../src/app/(tabs)/finance.tsx:175>)) в фиксированный `View` над прокруткой (фон `theme.palette.background`, нижняя граница hairline) — образец [`EDIT-15`](EDIT-15-TODAY-SCREEN.md:1).
- Подзаголовок ([`finance.tsx:179`](<../src/app/(tabs)/finance.tsx:179>)) удалить; стиль `subtitle` ([`finance.tsx:296`](<../src/app/(tabs)/finance.tsx:296>)) удалить.
- В ветке «Данные недоступны» ([`finance.tsx:59`](<../src/app/(tabs)/finance.tsx:59>)) заголовок оставить сверху в том же виде.
- Данные/хуки/логика периода не меняются ([`finance.tsx:85`](<../src/app/(tabs)/finance.tsx:85>)): `kind`, `anchor`, `customFrom`, `customTo`, `normalizePeriod` — как есть.

### 4.2. `PeriodSelector` — раздел дня, стрелки, календарь

- Удалить блок `anchor` ([`PeriodSelector.tsx:90`](../src/features/finance/components/PeriodSelector.tsx:90)): [`DatePicker`](../src/ui/DatePicker.tsx:1) «День-опора периода» и подсказку ([`PeriodSelector.tsx:98`](../src/features/finance/components/PeriodSelector.tsx:98)); убрать неиспользуемый импорт [`DatePicker`](../src/ui/DatePicker.tsx:1) (для `custom` он тоже уходит).
- Удалить блок `dates` с полями начала/конца ([`PeriodSelector.tsx:70`](../src/features/finance/components/PeriodSelector.tsx:70)).
- Строку периода ([`PeriodSelector.tsx:68`](../src/features/finance/components/PeriodSelector.tsx:68)) сделать нажимаемой (`Pressable`), открывающей `FinancePeriodSheet`; для `day/week/month/year` — режим `single`, для `custom` — `range`.
- У строки периода для `week/month/year` показать стрелки `‹`/`›` ([`Pressable`](../src/ui/theme.ts:1), зона нажатия ≥ `hitSlopSize`) по бокам от [`periodRangeLabel()`](../src/features/finance/financeView.ts:84); обработчик — `onSelectAnchor(shiftPeriodAnchor(anchor, kind, direction))`. Для `day` и `custom` стрелок нет.
- Ряд чипов [`FINANCE_PERIOD_OPTIONS`](../src/features/finance/financeView.ts:64) ([`PeriodSelector.tsx:56`](../src/features/finance/components/PeriodSelector.tsx:56)) сохраняется.
- Учесть пустую выручку и `busy`: стрелки/строка не активны при `busy`.

### 4.3. `SummaryBlock` / `summaryLines`

- [`SummaryBlock.tsx:31`](../src/features/finance/components/SummaryBlock.tsx:31): оставить «Период считается {basisLabel(summary.basis)}.» — второе предложение «Изделия и доставка показаны отдельно.» удалить.
- [`summaryLines()`](../src/features/finance/financeView.ts:205): заполнять `hint` **только** у строки `paid` ([`financeView.ts:235`](../src/features/finance/financeView.ts:235)); у `items`, `delivery`, `total`, `due`, `average` — `hint` не заполнять.

### 4.4. `taxLines`

- [`financeView.ts:975`](../src/features/finance/financeView.ts:975) и [`financeView.ts:982`](../src/features/finance/financeView.ts:982): подписи зависят от `tax.mode` — с процентом при `npd`, без процента при `none` (§3.1, решение 9). [`ProfitBlock`](../src/features/finance/components/ProfitBlock.tsx:1) не меняется — он рендерит строки как есть ([`ProfitBlock.tsx:45`](../src/features/finance/components/ProfitBlock.tsx:45)).

### 4.5. `ExpensesBlock`

- Удалить текст [`ExpensesBlock.tsx:63`](../src/features/finance/components/ExpensesBlock.tsx:63). Если стиль `hint` ([`ExpensesBlock.tsx:149`](../src/features/finance/components/ExpensesBlock.tsx:149)) больше не используется — удалить и его. Остальная подача сохраняется.

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Представление | [`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) | `summaryLines`: `hint` заполнен **только** у `paid` (переписать тест «каждая строка идёт с расшифровкой» [`financeView.test.ts:126`](../src/features/finance/__tests__/financeView.test.ts:126) — теперь расшифровка ровно одна) |
| Представление | [`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) | `taxLines`: при `npd` и ставках `{5, 7}` подписи содержат «(5 %)» и «(7 %)»; при `none` процент в подписях отсутствует; ключи строк не изменились ([`financeView.test.ts:331`](../src/features/finance/__tests__/financeView.test.ts:331)) |
| Представление | [`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) | `shiftPeriodAnchor`: `day` → ±1 день, `week` → ±7 дней, `month` → ±1 месяц (переход через границу года), `year` → ±1 год — **вынесено в `EDIT-38`** (в объёме `EDIT-32` не реализовывалось) |
| Домен (без изменений) | [`src/domain/__tests__/finance.test.ts`](../src/domain/__tests__/finance.test.ts:1) | Регрессия: формулы/период не менялись — тест остаётся зелёным без правок |

UI-поведение листа (`FinancePeriodSheet`) и стрелок проверяется **визуальным гейтом** (Правило 8); отдельных React-тестов в проекте для таких блоков нет.

---

## 6. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграционные тесты не требуются (схема не меняется). Порядок: **визуальный гейт** (Правило 8) → команды выше.

---

## 7. Критерии приёмки

- [x] Заголовок **«Финансы»** всегда виден сверху и не уезжает при прокрутке (фиксированная шапка); строка «Сколько заработали…» **удалена**.
- [ ] В блоке «Период» **нет** раздела «День-опора периода» (ни формы ввода, ни подсказки ниже); опора по умолчанию — **сегодня**. — **вынесено в `EDIT-38`** (в объёме `EDIT-32` не реализовывалось).
- [ ] Клик по строке актуального периода открывает **календарь-лист**. — **вынесено в `EDIT-38`**.
- [ ] При «Неделя» у строки периода есть **стрелки листания недель**, при «Месяц» — месяцев, при «Год» — годов; листание меняет границы периода (неделя с понедельника, календарный месяц, календарный год через [`normalizePeriod()`](../src/domain/finance.ts:123)). — **вынесено в `EDIT-38`**.
- [ ] Для произвольного периода открывается календарь **с двумя вкладками** «Начало»/«Конец»; из блока «Период» **поля дат убраны**, строка актуального периода остаётся. — **вынесено в `EDIT-38`**.
- [x] В «Сводке» фраза «Изделия и доставка показаны отдельно» **удалена**; подсказка под пунктами доходов осталась **только** у «Получено» («Деньги, фактически принятые за период»).
- [x] В «Налоге НПД» процент в подписях **динамический** (из настроек): при ставках 5/7 видно «(5 %)/(7 %)»; при выключенном налоге (**режим «НПД» выключен**) процент в подписях **не показывается**.
- [x] В «Расходах периода» текст «Включая затраты…» **удалён**.
- [x] Домен финансов/налога, ключи кэша, сервис/стор финансов, схема БД и миграции **не изменены**; график «Мои доходы» и топ изделий не затронуты.
- [x] `npx tsc --noEmit`, `npx expo lint`, `npm test` — зелёные; тесты `EDIT-30`/`EDIT-31`/`EDIT-28` остаются зелёными.
- [x] Ручной прогон Android (Expo Go, Правило 8) — **пройден заказчиком (отдельным шагом)**: заголовок сверху, подзаголовка нет; в сводке одна подсказка; процент налога совпадает с настройками и скрыт при выключенном налоге; текст в расходах убран. Пункты про «День-опору», стрелки листания и календарь с двумя вкладками — **вынесены в `EDIT-38`** (в объёме `EDIT-32` не реализовывались).

---

## 8. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Подача блока «Период» из `STAGE-5-FINANCE` §7.2 (чипы + отдельное поле «День-опора периода» + поля дат) **пересматривается**: форма опоры убирается, добавляются стрелки листания и календарь-лист с вкладками. Отметки этапа остаются историческим следом; ссылка — на настоящую спецификацию (`EDIT-32`).
- Решения `EDIT-12`/`EDIT-30` (график), `EDIT-31` (топ), `EDIT-28` (реактивность НПД) **не переоткрываются** — сохраняются без изменений. Правка использует их результат: ставки уже доступны в [`TaxBreakdown.rates`](../src/domain/tax.ts:114) и обновляются реактивно.
- Вариант «удалить процент из подписи» из задания **рассмотрен и отклонён** в пользу динамического (решение 9) — обоснование выше; пункт сохранён как история выбора.
- Настройки/поля ввода `PeriodSelector` для `custom` (`onSelectFrom`/`onSelectTo`) **сохраняются** — меняется только источник их вызова (лист вместо инлайн-полей).
- **Вынесено в `EDIT-38` (2026-12-26, по итогам визуального гейта `EDIT-32`).** Вся подача блока **«Период»** — удаление раздела «День-опора периода», кликабельная строка периода, **стрелки листания** недель/месяцев/годов (`shiftPeriodAnchor()`) и **календарь-лист `FinancePeriodSheet`** (режимы `single`/`range`, две вкладки «Начало/Конец») — **перенесена** в отдельную спецификацию [`plans/EDIT-38-PERIOD-CALENDAR.md`](EDIT-38-PERIOD-CALENDAR.md:1). Исходные пункты §1 (in scope), решений 3–7 (§2), контрактов §3.2–§3.3, §4.2 и критериев §7 **сохраняются как история** (правило «не удалять выполненные пункты») — они **не реализовывались** в объёме `EDIT-32`.

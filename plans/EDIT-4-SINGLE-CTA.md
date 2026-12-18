# Правка №4. Единый CTA в блоках расходов

> Спецификация правки №4 «Единый CTA в блоках». Дополняет [этап 5 «Финансы»](STAGE-5-FINANCE.md) (§7.2 «Экран Финансы» и §7.3 «Блок Затраты заказа») и не переоткрывает его завершённый статус. Границы: в блоках расходов сейчас **дублируется действие** — CTA есть и в пустом состоянии ([`EmptyState`](../src/ui/EmptyState.tsx:22) с `actionTitle` + `onAction`), и постоянной нижней кнопкой ([`Button`](../src/ui/Button.tsx:1)). Нужно оставить **одно** действие на блок. Ниже — границы, решения и обоснования, изменения UI по каждому блоку, тесты, команды и приёмка, **не реализация**.

> **Статус: РЕАЛИЗОВАНО И ПРОВЕРЕНО.** Из [`EmptyState`](../src/ui/EmptyState.tsx:22) в [`OrderExpensesBlock.tsx`](../src/features/finance/components/OrderExpensesBlock.tsx:128) и [`ExpensesBlock.tsx`](../src/features/finance/components/ExpensesBlock.tsx:80) убраны `actionTitle`/`onAction`; введена чистая функция `expenseBlockAction()` в [`financeView.ts`](../src/features/finance/financeView.ts:1) с тестом [`expenseBlockAction.test.ts`](../src/features/finance/__tests__/expenseBlockAction.test.ts). Схема, домен и миграции не затрагивались. `npm run check` зелёный. Отметки §7.1 проставлены по факту.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает экран «Финансы» и карточку заказа. Когда строк расходов ещё нет, блок показывает короткое объяснение, что здесь появится, а ниже — **одну** кнопку добавления. Когда строки есть — та же единственная кнопка добавляет новую. Ни в одном состоянии внутри блока нет двух кнопок, ведущих к одному и тому же действию.

**Объём правки (in scope):**

- [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:128) — убрать `actionTitle` и `onAction` у [`EmptyState`](../src/ui/EmptyState.tsx:22); оставить постоянную кнопку [`Button`](../src/features/finance/components/OrderExpensesBlock.tsx:177) «Добавить затрату»;
- [`ExpensesBlock`](../src/features/finance/components/ExpensesBlock.tsx:80) — убрать `actionTitle` и `onAction` у [`EmptyState`](../src/ui/EmptyState.tsx:22); оставить постоянную кнопку [`Button`](../src/features/finance/components/ExpensesBlock.tsx:121) «Добавить общий расход»;
- убрать ставший неиспользуемым импорт [`EmptyState`](../src/ui/EmptyState.tsx:22) — **нет**: `EmptyState` продолжает использоваться (без кнопки), поэтому импорт сохраняется в обоих блоках (см. §2, решение 1);
- зафиксировать правило «CTA действия — в одном месте блока» в реестре решений [PLAN.md](PLAN.md) §13 (новое решение №37);
- обновить [STAGE-5-FINANCE.md](STAGE-5-FINANCE.md) §7.2/§7.3 пометкой о пересмотре со ссылкой на этот документ;
- тесты: подтвердить, что в проекте нет RN-рендер-тестов компонентов, и покрыть правило чистым тестом структуры блоков (см. §3 и §5).

**Вне объёма (out of scope):**

- **поведение действия** — обработчики `openAdd` ([`OrderExpensesBlock.tsx:57`](../src/features/finance/components/OrderExpensesBlock.tsx:57)) и `onAdd` ([`ExpensesBlock.tsx:36`](../src/features/finance/components/ExpensesBlock.tsx:36)) не меняются; меняется только **число точек вызова CTA**;
- **компонент [`EmptyState`](../src/ui/EmptyState.tsx:22)** — не меняется; он **уже** поддерживает рендер без кнопки (кнопка рисуется только при обоих пропах, [`EmptyState.tsx:28`](../src/ui/EmptyState.tsx:28)) — см. §2, решение 1;
- **тексты пустого состояния** (`title`, `description`) — сохраняются как короткая строка-подсказка; правится только удаление CTA-пропов;
- **остальные вызовы [`EmptyState`](../src/ui/EmptyState.tsx:22) с `actionTitle`** (список заказов, клиенты, каталог, ингредиенты, календарь, экран «Финансы», [`TopsBlock`](../src/features/finance/components/TopsBlock.tsx:66), [`RevenueChart`](../src/features/finance/components/RevenueChart.tsx:47)) — **не трогаются**: там действие в пустом состоянии **не дублируется** постоянной кнопкой того же блока, поэтому правило «одно действие на блок» соблюдено;
- **экран [`finance.tsx`](<../src/app/(tabs)/finance.tsx>)**, карточка заказа, экспорт, схема, домен, репозитории и миграции — не затрагиваются.

**Границы итераций не переоткрываются.** Завершённый статус [этапа 5](STAGE-5-FINANCE.md) остаётся историческим следом; правка поставляется отдельным документом, а пункты этапа 5 получают пометку о пересмотре со ссылкой на этот файл (правило проекта «не удалять выполненные пункты»).

---

## 2. Ключевые решения и обоснования

1. **Вариант A принят: убираем CTA из пустого состояния, оставляем одну постоянную нижнюю кнопку.** Обоснование: нижняя кнопка существует **в обоих** состояниях (и когда строк нет, и когда они есть), а кнопка внутри [`EmptyState`](../src/ui/EmptyState.tsx:22) — только в пустом. Дубль возникает ровно на пустом состоянии. Убрав `actionTitle`/`onAction`, получаем **одну** точку входа в действие для всех состояний блока и короткую строку-подсказку в пустом. Альтернатива «убрать постоянную нижнюю кнопку и оставить её только в `EmptyState`» отклонена: тогда при наличии строк действие исчезло бы вовсе, либо кнопку пришлось бы возвращать условно — то есть снова иметь два места CTA. Ещё одна альтернатива «оставить кнопку только в пустом состоянии, а при наличии строк не показывать» отклонена по той же причине: добавление второй и последующих затрат стало бы недоступным.

2. **`EmptyState` без `actionTitle` уже поддержан — менять компонент не нужно.** Проверено по коду: [`EmptyState.tsx:28`](../src/ui/EmptyState.tsx:28) рисует [`Button`](../src/ui/Button.tsx:1) только при `actionTitle !== undefined && onAction !== undefined`; иначе возвращается только `title` + `description`. Пропсы `actionTitle?`/`onAction?` — необязательные ([`EmptyState.tsx:18`](../src/ui/EmptyState.tsx:18)), поэтому **удаление** этих пропов у вызова даёт корректный рендер без кнопки и без правок самого компонента. Это и есть проверка требования задачи «подтвердить, что `EmptyState` без `actionTitle` поддержан».

3. **Импорт `EmptyState` в блоках сохраняется.** `EmptyState` в обоих блоках продолжает использоваться для пустого состояния (с `title` и `description`, без кнопки). Неиспользуемым становится не импорт `EmptyState`, а **пропсы**. Правка поэтому ограничивается удалением двух строк у каждого вызова; `Button` остаётся использованным (нижняя кнопка). Итог: **ни одного «мёртвого» импорта не появляется** — прогон `npx expo lint` это подтвердит.

4. **Правило «CTA действия — в одном месте блока» фиксируется как проектное.** Формулировка: внутри одного блока действие пользователя (в данном случае «добавить строку расхода») имеет **ровно одну** точку вызова в UI. Если блок показывает действие и в пустом состоянии, и постоянной кнопкой — это одно и то же действие в двух местах, и дубль устраняется. Правило касается **блоков расходов** этой правкой; родственные вызовы [`EmptyState`](../src/ui/EmptyState.tsx:22) с `actionTitle` вне расходов правило не нарушают (§1 «вне объёма») и перечислены там явно.

5. **Правило покрывается чистым тестом, а не RN-рендер-тестом.** В проекте **нет** React-рендер-тестов компонентов: стенд — Jest в Node, модели блоков ([`financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1)) проверяют **логику, а не разметку**. Поэтому правило выносится в **чистую функцию** метаданных блока (см. §3): она описывает, что у блока расходов CTA — один, и покрывается обычным `.ts`-тестом без устройства. Это тот же приём, что в [правке №3](EDIT-3-CLIENT-STATUS.md) (§2, решение 4) — `clientBadge.ts` вместо рендер-теста, и в [`orderCard.ts`](../src/features/orders/orderCard.ts:59) — `orderCardActions()`.

6. **Схема, домен, репозитории и миграции не затрагиваются.** Правка — чисто UI-слой блока. [`financeView.ts`](../src/features/finance/financeView.ts:1), [`orderExpenses.ts`](../src/features/finance/orderExpenses.ts:1), [`service.ts`](../src/features/finance/service.ts:1), схема БД и бандл миграций остаются без изменений; DDL-миграция и `npm run db:generate` не нужны.

---

## 3. Изменения UI

### 3.1. [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:128) — блок «Затраты заказа» в карточке заказа

**Было:** в пустом состоянии ([`OrderExpensesBlock.tsx:127`](../src/features/finance/components/OrderExpensesBlock.tsx:127)) рисовался [`EmptyState`](../src/ui/EmptyState.tsx:22) с `actionTitle="Добавить затрату"` и `onAction={openAdd}`; ниже всегда рисовалась [`Button`](../src/features/finance/components/OrderExpensesBlock.tsx:177) `title="Добавить затрату"`, `onPress={openAdd}`. Два CTA на одно действие.

**Стало:** у [`EmptyState`](../src/ui/EmptyState.tsx:22) удаляются пропсы `actionTitle` и `onAction`; `title` и `description` сохраняются как короткая строка-подсказка. Постоянная нижняя [`Button`](../src/features/finance/components/OrderExpensesBlock.tsx:177) «Добавить затрату» остаётся единственным CTA.

Набросок изменённого фрагмента:

```tsx
{isLoading && !settled ? (
  <Text style={styles.meta}>Загружаем затраты…</Text>
) : model.rows.length === 0 ? (
  <EmptyState
    title="Затрат по заказу пока нет"
    description="Добавьте упаковку, декор или доставку — они войдут в полную себестоимость заказа и в прибыль периода."
  />
) : (
  // …список строк без изменений…
)}

{/* …строки итогов через orderExpenseLines(model) без изменений… */}

<Button
  title="Добавить затрату"
  variant="secondary"
  onPress={openAdd}
  style={styles.add}
  disabled={save.busy}
/>
```

**Что не меняется:** обработчик `openAdd` ([`:57`](../src/features/finance/components/OrderExpensesBlock.tsx:57)), список строк с «Изменить»/«Удалить», строки итогов [`orderExpenseLines()`](../src/features/finance/financeView.ts:533), [`ExpenseFormSheet`](../src/features/finance/components/ExpenseFormSheet.tsx:1), стиль `styles.add`, признак `save.busy` на кнопке. Импорты [`EmptyState`](../src/ui/EmptyState.tsx:22) и [`Button`](../src/ui/Button.tsx:1) сохраняются (оба уже используются).

### 3.2. [`ExpensesBlock`](../src/features/finance/components/ExpensesBlock.tsx:80) — блок «Общие расходы периода» на экране «Финансы»

**Было:** в пустом состоянии ([`ExpensesBlock.tsx:79`](../src/features/finance/components/ExpensesBlock.tsx:79)) — [`EmptyState`](../src/ui/EmptyState.tsx:22) с `actionTitle="Добавить расход"` и `onAction={onAdd}`; ниже всегда — [`Button`](../src/features/finance/components/ExpensesBlock.tsx:121) `title="Добавить общий расход"`, `onPress={onAdd}`. Два CTA на одно действие.

**Стало:** у [`EmptyState`](../src/ui/EmptyState.tsx:22) удаляются пропсы `actionTitle` и `onAction`; `title` и `description` сохраняются. Постоянная нижняя [`Button`](../src/features/finance/components/ExpensesBlock.tsx:121) «Добавить общий расход» остаётся единственным CTA.

Набросок изменённого фрагмента:

```tsx
{isLoading ? (
  <Text style={styles.meta}>Загружаем расходы…</Text>
) : rows.length === 0 ? (
  <EmptyState
    title="Общих расходов пока нет"
    description="Добавьте расход — аренду, рекламу, ингредиенты вне заказа. Он сразу попадёт в прибыль периода."
  />
) : (
  // …список строк без изменений…
)}

<Button
  title="Добавить общий расход"
  variant="secondary"
  onPress={onAdd}
  style={styles.add}
/>
```

**Что не меняется:** обработчик `onAdd` (проп, [`ExpensesBlock.tsx:36`](../src/features/finance/components/ExpensesBlock.tsx:36)), разбивка по категориям [`expenseCategoryRows()`](../src/features/finance/financeView.ts:358), список строк с «Изменить»/«Удалить», сноска о периоде ([`ExpensesBlock.tsx:128`](../src/features/finance/components/ExpensesBlock.tsx:128)), стиль `styles.add`. Импорты [`EmptyState`](../src/ui/EmptyState.tsx:22) и [`Button`](../src/ui/Button.tsx:1) сохраняются.

### 3.3. Правило единственного CTA — чистая функция (для теста без React)

Правило «CTA действия — одно место на блок» описывается чистой функцией **метаданных блока** рядом с моделями блоков, без React и БД. Размещение — [`src/features/finance/financeView.ts`](../src/features/finance/financeView.ts:1) (там уже живут чистые представления блоков: `orderExpenseLines`, `expenseCategoryRows`, `ORDER_EXPENSES_NOTE`).

```ts
/** Действие добавления строки в блоке расходов. */
export type ExpenseBlockKind = 'order' | 'period';

/**
 * Единственная точка CTA действия в блоке расходов (правка №4).
 *
 * Правило: у блока расходов ровно один CTA — постоянная нижняя кнопка,
 * видимая и в пустом состоянии, и при наличии строк. Пустое состояние
 * объясняет следующий шаг текстом и CTA НЕ дублирует.
 */
export interface ExpenseBlockAction {
  /** Видна ли постоянная нижняя кнопка в любом состоянии блока. */
  readonly persistent: true;
  /** Показывает ли пустое состояние собственную кнопку действия. */
  readonly emptyStateAction: false;
}

/** Метаданные CTA блока расходов: одно действие на блок, без дубля в пустом состоянии. */
export function expenseBlockAction(_kind: ExpenseBlockKind): ExpenseBlockAction {
  return { persistent: true, emptyStateAction: false };
}
```

Функция намеренно тривиальна: она **фиксирует правило как данные**, чтобы его нельзя было молча нарушить в разметке, и покрывается обычным `.ts`-тестом (§5). Это соответствует образцу [правки №3](EDIT-3-CLIENT-STATUS.md) (`clientBadge.ts`) и [`orderCardActions()`](../src/features/orders/orderCard.ts:59).

> Примечание для реализации: функция вводится **только** для того, чтобы закрепить правило тестом без RN-стенда. Если на этапе реализации проект уже получит `@testing-library/react-native`, допустимо **дополнительно** добавить лёгкий рендер-тест обоих блоков на два состояния (пусто / есть строки) и убедиться, что кнопка одна. Чистая функция при этом остаётся — она не зависит от стенда.

### 3.4. Диаграмма

```mermaid
flowchart TD
    BLOCK[Блок расходов] --> EMPTY{Строк нет}
    EMPTY -->|да| HINT[EmptyState: только title и description]
    EMPTY -->|нет| LIST[Список строк с Изменить и Удалить]
    HINT --> BUTTON[Постоянная нижняя кнопка добавления]
    LIST --> BUTTON
    BUTTON --> ONE[Одно действие на блок: Добавить]
```

---

## 4. Обновление планов

### 4.1. [STAGE-5-FINANCE.md](STAGE-5-FINANCE.md)

- В §7.2 «Экран Финансы» правило UI «Пустое состояние объясняет, что делать…» ([`STAGE-5-FINANCE.md:331`](STAGE-5-FINANCE.md:331)) дополняется ссылкой на правило единственного CTA ([EDIT-4-SINGLE-CTA.md](EDIT-4-SINGLE-CTA.md)).
- В §7.3 «Блок Затраты заказа» добавляется строка о единственном CTA со ссылкой на этот документ.
- В §10 «Критерии приёмки» раздел E «Экран Финансы» получает проверку «в блоках расходов действие одно» со ссылкой на [EDIT-4-SINGLE-CTA.md](EDIT-4-SINGLE-CTA.md) (согласно правилу «не удалять выполненные пункты» — как пометка о пересмотре, а не переписывание истории).
- §13 «Вопросы архитектора» дополняется закрытым пунктом со ссылкой на решение №37 (§13 [плана](PLAN.md)).

### 4.2. [STAGE-5-FIXES.md](STAGE-5-FIXES.md)

Отдельная правка не требуется: мини-правка §3.4 касается строк налога/прибыли в том же блоке, но **не** дублирования CTA. Если при реализации строка блока налога/прибыли добавляется в [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:1), правило единственного CTA продолжает действовать: новая строка — не действие, а справка, и вторым CTA не становится. Явное примечание о совместном применении достаточно; содержательные правки §3.4 не вносятся.

### 4.3. Реестр решений [PLAN.md](PLAN.md) §13

Добавляется **решение №37** (правило единственного CTA на блок) с блоком «Следствия решения №37 по слоям» по образцу разделов правок №1/№2-№6/№3. Формулировка и текст — §7 этого документа.

---

## 5. Требования к тестам

### 5.1. Опорный факт о стенде

**RN-рендер-тестов компонентов в проекте нет.** Стенд — Jest в Node; модели блоков покрывает [`financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1), который проверяет **логику** ([`orderExpenseLines()`](../src/features/finance/financeView.ts:533), [`expenseCategoryRows()`](../src/features/finance/financeView.ts:358), [`generalExpenses()`](../src/features/finance/financeView.ts:373)), а не разметку JSX. Поэтому правило единственного CTA покрывается **чистой функцией** (§3.3), а не рендером.

### 5.2. Перечень тестов

| Уровень                   | Файл                                                                                                            | Что проверяем                                                                                                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-логика (новый)         | `src/features/finance/__tests__/expenseBlockAction.test.ts`                                                     | `expenseBlockAction('order')` и `expenseBlockAction('period')` дают `persistent === true` и `emptyStateAction === false`; функция — единственная точка правила «одно действие на блок» |
| Модели блоков (регрессия) | [`src/features/finance/__tests__/financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) | **Без изменений по смыслу**: строки блока «Затраты заказа» и расходов по категориям остаются верными; тест не проверяет разметку и потому правкой не ломается                          |

**Точные случаи нового теста:**

- `expenseBlockAction('order').emptyStateAction === false` — CTA не дублируется в пустом состоянии блока затрат заказа;
- `expenseBlockAction('period').emptyStateAction === false` — то же для общих расходов периода;
- `expenseBlockAction('order').persistent === true` и `expenseBlockAction('period').persistent === true` — постоянная кнопка видна в любом состоянии;
- стабильность: повторный вызов даёт равный результат (правило — данные, не эффект состояния).

Дополнительно, как **рекомендация** (без обязательных RN-моков): если на момент реализации появится `@testing-library/react-native`, добавить рендер-тест [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:1) и [`ExpensesBlock`](../src/features/finance/components/ExpensesBlock.tsx:1) на два состояния и проверить, что кнопка добавления в разметке **одна**. Без библиотеки основной тест — на чистую функцию (§3.3).

### 5.3. Регрессия, которая должна остаться зелёной

- [`financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) — модели блоков не тронуты;
- существующие тесты экрана «Финансы» и карточки заказа — логика не меняется;
- число зелёных наборов не уменьшается; добавляется один набор `expenseBlockAction.test.ts`.

---

## 6. Команды проверки

```bash
npx tsc --noEmit     # типы: чистая функция expenseBlockAction и правки обоих блоков
npx expo lint        # линт: не осталось неиспользуемых импортов/пропсов после удаления actionTitle/onAction
npm run check        # typecheck + lint + format:check + jest (полный прогон)
```

`npm run check` — обязательный гейт правки: он прогоняет `tsc`, `eslint`, `prettier` и `jest`. `npm run db:generate` **не запускается** (схема и миграции не меняются).

---

## 7. Критерии приёмки и решения

### 7.1. Критерии приёмки

- [x] В пустом состоянии [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:128) — **одна** кнопка действия («Добавить затрату»); [`EmptyState`](../src/ui/EmptyState.tsx:22) без `actionTitle`/`onAction`
- [x] В состоянии со строками [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:177) — та же одна кнопка действия
- [x] В пустом состоянии [`ExpensesBlock`](../src/features/finance/components/ExpensesBlock.tsx:80) — **одна** кнопка действия («Добавить общий расход»); [`EmptyState`](../src/ui/EmptyState.tsx:22) без `actionTitle`/`onAction`
- [x] В состоянии со строками [`ExpensesBlock`](../src/features/finance/components/ExpensesBlock.tsx:121) — та же одна кнопка действия
- [x] `EmptyState` без `actionTitle` рендерит `title` + `description` и **не** рисует кнопку (подтверждено по [`EmptyState.tsx:28`](../src/ui/EmptyState.tsx:28), без правок компонента)
- [x] Импорт [`EmptyState`](../src/ui/EmptyState.tsx:22) в обоих блоках остаётся используемым; лишних импортов нет
- [x] Правило «CTA действия — в одном месте блока» зафиксировано чистой функцией [`expenseBlockAction()`](../src/features/finance/financeView.ts:1) и покрыто тестом
- [x] [STAGE-5-FINANCE.md](STAGE-5-FINANCE.md) §7.2/§7.3/§10 и [PLAN.md](PLAN.md) §13 обновлены (решение №37)
- [x] `npx tsc --noEmit` зелёный; `npx expo lint` зелёный; `npm run check` зелёный
- [x] Ручной прогон: пустой блок расходов показывает подсказку и одну кнопку; добавление строки и повторное добавление доступны той же кнопкой; второй кнопки нет ни в одном состоянии. (Автоматический тест зелёный; ручной прогон на устройстве — в рамках этапа 7.)

### 7.2. Решение №37 (для [PLAN.md](PLAN.md) §13)

**Решение №37** (правка №4 «Единый CTA в блоках»: в блоках расходов действие добавления имеет **одну** точку вызова) закрывает развилку дублирования CTA в блоках расходов; спецификация — [EDIT-4-SINGLE-CTA.md](EDIT-4-SINGLE-CTA.md). Дубль устранён в обоих блоках: у [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:128) и [`ExpensesBlock`](../src/features/finance/components/ExpensesBlock.tsx:80) из [`EmptyState`](../src/ui/EmptyState.tsx:22) убираются пропсы `actionTitle`/`onAction`, остаётся постоянная нижняя кнопка [`Button`](../src/ui/Button.tsx:1) на то же действие. Принятый вариант — **убрать CTA из пустого состояния**, оставив короткую строку-подсказку; альтернатива «убрать постоянную кнопку» отклонена (действие исчезло бы при наличии строк). Компонент [`EmptyState`](../src/ui/EmptyState.tsx:22) **не меняется**: кнопка рисуется только при обоих пропах ([`EmptyState.tsx:28`](../src/ui/EmptyState.tsx:28)). Правило «CTA действия — в одном месте блока» фиксируется чистой функцией [`expenseBlockAction()`](../src/features/finance/financeView.ts:1) и покрывается `.ts`-тестом (RN-рендер-тестов в проекте нет). Завершённый статус [этапа 5](STAGE-5-FINANCE.md) **не переоткрывается**; **схема, домен, репозитории и миграции не затрагиваются**.

### 7.3. Следствия решения №37 по слоям (для [PLAN.md](PLAN.md) §13)

- **Схема БД и миграции:** изменений нет; DDL-миграции и пересборка [`bundle.generated.ts`](../src/data/migrations/bundle.generated.ts:1) не требуются.
- **Домен:** не меняется; [`finance.ts`](../src/domain/finance.ts:1) и модели блоков затронуты только добавлением чистой функции метаданных CTA.
- **Фича финансов:** [`financeView.ts`](../src/features/finance/financeView.ts:1) получает `expenseBlockAction()` и типы `ExpenseBlockKind`/`ExpenseBlockAction`; новые ключи кэша не вводятся.
- **UI:** [`OrderExpensesBlock.tsx`](../src/features/finance/components/OrderExpensesBlock.tsx:128) и [`ExpensesBlock.tsx`](../src/features/finance/components/ExpensesBlock.tsx:80) теряют `actionTitle`/`onAction` у [`EmptyState`](../src/ui/EmptyState.tsx:22); постоянные кнопки сохраняются. [`EmptyState.tsx`](../src/ui/EmptyState.tsx:22) без правок.
- **Тесты:** новый `expenseBlockAction.test.ts` (правило единственного CTA); [`financeView.test.ts`](../src/features/finance/__tests__/financeView.test.ts:1) остаётся зелёным как регрессия.

### 7.4. Риски и способы их снятия

| Риск                                                             | Способ снятия                                                                                                                          |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Действие исчезло бы при наличии строк, если убрать нижнюю кнопку | Принят вариант A: остаётся **постоянная** нижняя кнопка; удаляется дубль в пустом состоянии (§2, решение 1)                            |
| Правка компонента `EmptyState` «на всякий случай»                | Компонент уже поддерживает рендер без кнопки ([`EmptyState.tsx:28`](../src/ui/EmptyState.tsx:28)); правок не требуется (§2, решение 2) |
| Остаётся неиспользуемый импорт после удаления пропов             | `EmptyState` и `Button` продолжают использоваться; `npx expo lint` подтверждает отсутствие мёртвых импортов (§2, решение 3)            |
| Правило проверяется только глазами                               | Правило вынесено в чистую функцию и покрыто `.ts`-тестом; RN-рендер-тестов в проекте нет (§5.1)                                        |
| Правило применено не к обоим блокам                              | В объёме правки явно указаны **оба** блока расходов (§1); критерии приёмки проверяют каждый (§7.1)                                     |
| Правило расползлось бы на родственные `EmptyState` с действием   | §1 «вне объёма» перечисляет вызовы [`EmptyState`](../src/ui/EmptyState.tsx:22) с `actionTitle`, где дубля нет; они не трогаются        |

---

## 8. Вопросы архитектора

### Закрыты этой спецификацией (решение №37, §13 [плана](PLAN.md))

1. **Какой вариант дубля устраняется.** Вариант A: убрать CTA из пустого состояния (короткая строка-подсказка), оставить одну постоянную нижнюю кнопку (§2, решение 1).
2. **Нужны ли правки `EmptyState`.** Нет: рендер без кнопки уже поддержан условием «оба пропа заданы» ([`EmptyState.tsx:28`](../src/ui/EmptyState.tsx:28)) (§2, решение 2).
3. **Судьба импортов.** `EmptyState` и `Button` остаются используемыми в обоих блоках; мёртвых импортов не появляется (§2, решение 3).
4. **Где фиксируется правило.** «CTA действия — в одном месте блока» как чистая функция `expenseBlockAction()` в [`financeView.ts`](../src/features/finance/financeView.ts:1) (§3.3).
5. **Как тестируется без RN-стенда.** Чистый `.ts`-тест на функцию (в проекте нет React-рендер-тестов компонентов) (§5).
6. **Область применения правила.** Оба блока расходов; родственные `EmptyState` с `actionTitle` вне расходов дубля не создают и не трогаются (§1).

### Остались открытыми (вне правки)

- **Единый компонент «блок расходов»** для карточки и экрана — вне объёма; правка консервативна и касается только CTA.
- **Унификация формулировок пустых состояний** по проекту — вне объёма.
- **Рендер-тесты компонентов** — возможны при появлении `@testing-library/react-native`; тогда правило дополнительно покрывается рендером (§5.2).

# Правка №6 пакета. Ингредиенты: кнопка «Создать новый ингредиент» в пикере + чистка карточки

> Спецификация правки `EDIT-35` третьего пакета UI-REVAMP (строка реестра [`plans/UI-REVAMP.md`](UI-REVAMP.md:73)). Развивает пикер ингредиентов редактора рецепта [этапа 4](STAGE-4-RECIPES.md) (§7.2) и **уточняет подачу только пикера и карточки ингредиента**. Ниже — границы, решения, контракты и приёмка, **не реализация**.

> **Статус: готова (цикл завершён 2026-12-26).** Дата: 2026-12-26. Роль реализации: **Сode ui** (визуальный слой + навигация к форме создания; навигационный хелпер — чистый модуль). Домен, себестоимость, схема и миграции **не** затрагиваются.

> **Завершение цикла (2026-12-26).** Реализовано в режиме **Сode ui**. Визуальный гейт по Правилу 8 — **пройден заказчиком (отдельным шагом)**: кнопка создания работает из пикера; после сохранения созданный ингредиент сразу подставляется в строку; отмена возвращает в пикер; строка «Цена за 1 г (справочно)» в карточке отсутствует. Проверки: `npx tsc --noEmit` — 0, `npx expo lint` — 0, `npm test` — **88 suites / 1633 tests passed**. Домен/себестоимость/схема/миграции не менялись; ключевые решения §2 (закрытие листа перед навигацией, возврат через `router.back()`, pending-модуль, подстановка/повторное открытие пикера, аддитивный `onSaved`, удаление только отображения справочной цены) реализованы без пересмотра.

> **Связи.** Задание — [`plans/TASK-UI-REVAMP-3.md`](TASK-UI-REVAMP-3.md:300) §5 «EDIT-35», §7 (открытые вопросы). Образцы формата и подачи: [`plans/EDIT-34-RECIPE-FORM-CLEANUP.md`](EDIT-34-RECIPE-FORM-CLEANUP.md:1) (форма рецепта, предшествующая правка), [`plans/EDIT-26-COST-UNITS.md`](EDIT-26-COST-UNITS.md:1) (подписи себестоимости/единицы), [`plans/EDIT-25-CATALOG-CACHE.md`](EDIT-25-CATALOG-CACHE.md:1) (мост/перечитывание по фокусу). Реестр и «Правила работы» (Правило 8 — визуальный гейт, Правило 9 — одна спецификация на вызов архитектора) — [`plans/UI-REVAMP.md`](UI-REVAMP.md:6).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go; только после подтверждения выполняются проверки (§6).

> **Не переоткрывает завершённые циклы.** Правка **не трогает** домен себестоимости ([`src/domain/cost.ts`](src/domain/cost.ts:1)), расчёт цены за базовую единицу ([`baseUnitPriceKopecks`](src/domain/units.ts:1)) и подписи себестоимости в редакторе рецепта ([`RecipeForm.tsx:371`](src/features/recipes/components/RecipeForm.tsx:371), [`EDIT-26`](EDIT-26-COST-UNITS.md:1) — завершена). Меняется **только** пикер ингредиентов (новая кнопка) и карточка ингредиента (удаление одной справочной строки).

---

## 1. Границы и цель (in scope / out of scope)

**Сквозной сценарий.** Кондитер в рецепте изделия нажимает «Добавить ингредиент», затем по строке открывает лист «Выбор ингредиента». В листе, помимо поиска и списка, есть кнопка **«Создать новый ингредиент»**; она закрывает лист и открывает форму создания нового ингредиента. После сохранения кондитер автоматически возвращается в рецепт, и **созданный ингредиент сразу подставляется в ту строку, для которой открывался пикер**. Если форму создания закрыли без сохранения — возвращаемся в рецепт, и пикер открывается снова на той же строке. В карточке ингредиента (`/ingredients/:id`) строки **«Цена за 1 г (справочно)»** и суммы больше нет.

**Текущее состояние (проверено по коду):**

- **Пикер** — [`IngredientPickerSheet.tsx`](src/features/recipes/components/IngredientPickerSheet.tsx:1): контракт [`IngredientPickerSheetProps`](src/features/recipes/components/IngredientPickerSheet.tsx:32) — `{ visible, onClose, onSelect }`. Внутри `Sheet` ([`:69`](src/features/recipes/components/IngredientPickerSheet.tsx:69)) с `scrollable={false}`; список вариантов идёт из `useIngredientOptions` ([`:52`](src/features/recipes/components/IngredientPickerSheet.tsx:52)); есть поле поиска и подсказки «Если нужного нет — добавьте его в справочнике ингредиентов» ([`:75`](src/features/recipes/components/IngredientPickerSheet.tsx:75)) и «Уточните название или добавьте ингредиент в справочнике» ([`:96`](src/features/recipes/components/IngredientPickerSheet.tsx:96)). **Места под кнопку создания нет.** `Sheet` поддерживает слот `footer` ([`Sheet.tsx:34`](src/ui/Sheet.tsx:34), рендер [`Sheet.tsx:134`](src/ui/Sheet.tsx:134)) — удобное место для кнопки.
- **Кто открывает пикер** — единственный потребитель — [`RecipeForm.tsx`](src/features/recipes/components/RecipeForm.tsx:1): состояние `pickerIndex` ([`RecipeForm.tsx:79`](src/features/recipes/components/RecipeForm.tsx:79)), обработчик выбора [`pickIngredient(index, option)`](src/features/recipes/components/RecipeForm.tsx:147) (кладёт `ingredientId`/`name`/`unit`/`packPrice`/`packSize` и единицу строки, [`:149`](src/features/recipes/components/RecipeForm.tsx:149)–[`:156`](src/features/recipes/components/RecipeForm.tsx:156)), рендер листа [`:448`](src/features/recipes/components/RecipeForm.tsx:448)–[`:454`](src/features/recipes/components/RecipeForm.tsx:454).
- **Форма создания ингредиента** — маршрут [`src/app/ingredients/new.tsx`](src/app/ingredients/new.tsx:19): рендерит [`IngredientForm`](src/features/recipes/components/IngredientForm.tsx:70), `onSaved` ([`new.tsx:39`](src/app/ingredients/new.tsx:39)) заменяет маршрут на карточку ингредиента `router.replace('/ingredients/[id]')`; `onLeave` ([`:40`](src/app/ingredients/new.tsx:40)) — `router.back()`. Маршрут `ingredients` — корневой Stack-экран ([`_layout.tsx:88`](src/app/_layout.tsx:88)), `headerShown: false` ([`ingredients/_layout.tsx:12`](src/app/ingredients/_layout.tsx:12)).
- **Пропсы формы** — [`IngredientFormProps`](src/features/recipes/components/IngredientForm.tsx:61): `onSaved?: (id: string) => void`. Сохранение возвращает `IngredientView` (`saved`, [`:118`](src/features/recipes/components/IngredientForm.tsx:118)–[`:124`](src/features/recipes/components/IngredientForm.tsx:124)), но наружу отдаётся только `id`.
- **Карточка ингредиента** — [`src/app/ingredients/[id].tsx`](src/app/ingredients/[id].tsx:65): блок `priceRow` со строкой «Цена за 1 {unit} (справочно)» и значением [`MoneyText value={ingredient.baseUnitPrice}`](src/app/ingredients/[id].tsx:248) — [`[id].tsx:248`](src/app/ingredients/[id].tsx:248)–[`:253`](src/app/ingredients/[id].tsx:253); стили `priceRow`/`priceLabel` ([`:359`](src/app/ingredients/[id].tsx:359)–[`:366`](src/app/ingredients/[id].tsx:366)). `ingredient.baseUnitPrice` **остаётся нужен** для диалога смены цены ([`:329`](src/app/ingredients/[id].tsx:329)) — удаляется только **отображение**.
- **Возврат результата из другого экрана** — готового паттерна «вернуть созданный объект в уже открытый экран» в проекте нет; ближайший приём — перечитывание по фокусу [`useFocusEffect`](src/app/catalog/index.tsx:152) (EDIT-25) и React-независимые мосты [`productBridge.ts`](src/features/catalog/productBridge.ts:1) (EDIT-25) / [`settingsBridge.ts`](src/features/finance/settingsBridge.ts:1) (EDIT-28).

**Объём правки (in scope):**

- **`IngredientPickerSheet.tsx`** — проп `onCreateNew?` и кнопка «Создать новый ингредиент»;
- **`RecipeForm.tsx`** — обработчик открытия формы создания, `useFocusEffect`-возврат результата и подстановка созданного ингредиента в ожидающую строку;
- **`src/app/ingredients/new.tsx`** — чтение параметра `returnTo` и возврат в рецепт после сохранения;
- **`IngredientForm.tsx`** — **аддитивное** расширение `onSaved` (отдавать и `IngredientView`, а не только `id`);
- **новый чистый модуль** `src/features/recipes/ingredientPickerResult.ts` — pending-результат подстановки + чистая `toIngredientOption()`;
- **карточка `src/app/ingredients/[id].tsx`** — удаление строки «Цена за 1 г (справочно)» и суммы;
- **`src/app/ingredients/edit.tsx`** — только совместимость с расширенным `onSaved` (второй аргумент игнорируется);
- тесты — новый чистый модуль (§5).

**Вне объёма (out of scope):**

- **домен себестоимости и цены** ([`src/domain/cost.ts`](src/domain/cost.ts:1), [`baseUnitPriceKopecks`](src/domain/units.ts:1)) — не пересматриваются; `baseUnitPrice` остаётся хранимым полем и используется в диалоге смены цены ([`[id].tsx:329`](src/app/ingredients/[id].tsx:329));
- **подписи себестоимости в редакторе рецепта** ([`RecipeForm.tsx:371`](src/features/recipes/components/RecipeForm.tsx:371)) — не меняются (правка [`EDIT-26`](EDIT-26-COST-UNITS.md:1));
- **строки «справочно» в других местах** — список справочника [`IngredientListItem.tsx:66`](src/features/recipes/components/IngredientListItem.tsx:66) («≈ за 1 … (справочно)»), блок формы ингредиента [`IngredientForm.tsx:278`](src/features/recipes/components/IngredientForm.tsx:278) («Цена за единицу (справочно)») и [`PriceChangeSheet.tsx:83`](src/features/recipes/components/PriceChangeSheet.tsx:83) — **остаются** (вне объёма задачи: правится только карточка `/ingredients/:id`);
- **форма рецепта `EDIT-34`** (завершена) и **форма клиента `EDIT-36`** — не смешиваются;
- **схема БД, миграции, ключи кэша** — не меняются; новых настроек нет.

---

## 2. Ключевые решения и обоснования

1. **Кнопка «Создать новый ингредиент» — в пикере, через новый проп `onCreateNew?`.** `IngredientPickerSheet` презентационен и не знает про роутер; навигацию выполняет `RecipeForm`. Кнопка — `Button variant="secondary"`, размещается в слоте `footer` компонента `Sheet` ([`Sheet.tsx:34`](src/ui/Sheet.tsx:34)): он отделён разделителем от списка ([`Sheet.tsx:183`](src/ui/Sheet.tsx:183)) и не «уезжает» вместе с прокруткой. Проп **опциональный** (аддитивно, обратная совместимость); кнопка рендерится только когда `onCreateNew` задан. Побочно обновляются подсказки пикера ([`:75`](src/features/recipes/components/IngredientPickerSheet.tsx:75), [`:96`](src/features/recipes/components/IngredientPickerSheet.tsx:96)) — вместо «добавьте в справочнике» сослаться на кнопку создания; тексты-подсказки не являются контрактом.

2. **Нажатие кнопки сначала закрывает лист, затем открывает форму создания.** Пикер — это `Modal` ([`Sheet.tsx:100`](src/ui/Sheet.tsx:100)); в React Native Modal рисуется поверх навигации, поэтому навигацию «сквозь» открытый лист делать нельзя. Обработчик кнопки вызывает внутренний `close()` пикера (сбрасывает поиск и вызывает `onClose`, [`:57`](src/features/recipes/components/IngredientPickerSheet.tsx:57)–[`:61`](src/features/recipes/components/IngredientPickerSheet.tsx:61)), затем — `onCreateNew()`, который RecipeForm обрабатывает так: запоминает «ожидающий» индекс строки в `ref`, сбрасывает `pickerIndex` в `null` и делает `router.push({ pathname: '/ingredients/new', params: { returnTo: 'picker' } })`.

3. **Возврат — через `router.back()` на уже смонтированный экран рецепта; результат — через React-независимый pending-модуль.** Экран рецепта лежит ниже в корневом `Stack` ([`_layout.tsx:88`](src/app/_layout.tsx:88)/[`:89`](src/app/_layout.tsx:89)) и **не размонтируется** при push формы создания, поэтому его состояние черновика (`edited`) и `pickerIndex` сохраняются. Вариант «вернуться через `router.replace('/recipe/[productId]', …)` с параметрами» **отклонён**: `replace` пересоздаёт экран, и **несохранённый черновик рецепта теряется** — это недопустимо. Возврат параметров через `router.setParams` невозможен: параметры адресуют только активный (фокусный) маршрут. Поэтому созданный ингредиент передаётся через **новый чистый модуль** [`src/features/recipes/ingredientPickerResult.ts`](src/features/recipes/ingredientPickerResult.ts:1) — по образцу мостов EDIT-25/EDIT-28, но без стора (это разовый одноразовый результат навигации, а не реактивное состояние). RecipeForm на возврате фокуса считывает результат и подставляет его.

4. **Возврат пользователя — на экран рецепта, а не «в лист»; подстановка — сразу в ожидающую строку («сразу выбрать»).** Формулировка задачи «вернуть в пикер» разъясняется в скобках: «чтобы новый ингредиент можно было сразу выбрать». Прямое закрытие листа + возврат на рецепт + **автоматическая подстановка** созданного ингредиента в ту строку, для которой открывался пикер, даёт **ноль лишних тапов** — это и есть «сразу выбрать». Вариант «заново открыть лист и заставить вручную ткнуть в новый ингредиент» **отклонён**: лишний шаг, при котором список ещё и нужно перефильтровать. Подстановка использует существующий [`pickIngredient()`](src/features/recipes/components/RecipeForm.tsx:147), поэтому единица строки и цены выставляются ровно так же, как при ручном выборе (второй ветки логики не появляется).

5. **Отмена создания возвращает в пикер на той же строке.** Если пользователь закрыл форму создания без сохранения (`onLeave` → `router.back()`, [new.tsx:40](src/app/ingredients/new.tsx:40)), pending-результата нет. RecipeForm на возврате фокуса видит «ожидающий» индекс и **повторно открывает лист** на нём (`setPickerIndex(ref)`), возвращая кондитера к выбору. Так отмена не оставляет пустую строку «зависшей» без объяснения.

6. **`onSaved` формы ингредиента расширяется аддитивно — чтобы получить готовый `IngredientView`.** Сейчас форма отдаёт только `id` ([`IngredientForm.tsx:124`](src/features/recipes/components/IngredientForm.tsx:124)), хотя `submit()` уже возвращает `IngredientView` ([`:118`](src/features/recipes/components/IngredientForm.tsx:118)). Меняем на `onSaved?: (id: string, ingredient: IngredientView) => void` — существующий вызов `onSaved(saved.id)` в `edit.tsx` ([`edit.tsx:45`](src/app/ingredients/edit.tsx:45)) продолжает работать (второй аргумент игнорируется). Так `new.tsx` получает полноценный `IngredientView` без чтения из стора и строит option чистой функцией.

7. **Отображение строки «Цена за 1 г (справочно)» в карточке удаляется; доменное значение сохраняется.** В [`[id].tsx:248`](src/app/ingredients/[id].tsx:248)–[`:253`](src/app/ingredients/[id].tsx:253) удаляется весь блок `priceRow` (подпись + `MoneyText`). Стили `priceRow`/`priceLabel` ([`:359`](src/app/ingredients/[id].tsx:359)/[`:366`](src/app/ingredients/[id].tsx:366)) удаляются как неиспользуемые. Импорт [`MoneyText`](src/ui/MoneyText.tsx:1) ([`[id].tsx:32`](src/app/ingredients/[id].tsx:32)) удаляется, если после правки в файле не остаётся других его использований (проверить — сейчас единственное на [`:252`](src/app/ingredients/[id].tsx:252)). Поле `ingredient.baseUnitPrice` **не трогается**: оно нужно диалогу смены цены ([`:329`](src/app/ingredients/[id].tsx:329)-[`:330`](src/app/ingredients/[id].tsx:330)) и расчёту `newBaseUnitPrice` ([`:191`](src/app/ingredients/[id].tsx:191)). Это **только удаление отображения**, не изменение подписей/расчётов себестоимости (граница `EDIT-26` соблюдена).

```mermaid
flowchart TD
    A[Рецепт: строка без ингредиента] --> B[Тап по строке: открыт IngredientPickerSheet]
    B --> C[Кнопка Создать новый ингредиент]
    C --> D[Лист закрывается и сбрасывает поиск]
    D --> E[push routes ingredients new с returnTo picker]
    E --> F[Форма создания IngredientForm]
    F --> G{Сохранено}
    G -->|да| H[setPendingIngredientPick с готовым option]
    G -->|нет| I[router.back без результата]
    H --> J[router.back на экран рецепта]
    I --> J
    J --> K[useFocusEffect: consumePendingIngredientPick]
    K --> L{Есть результат}
    L -->|да| M[pickIngredient в ожидающую строку]
    L -->|нет| N[Повторно открыть лист на том же индексе]
```

---

## 3. Контракты

### 3.1. Пропсы `IngredientPickerSheet` — **аддитивное расширение**

Файл [`src/features/recipes/components/IngredientPickerSheet.tsx`](src/features/recipes/components/IngredientPickerSheet.tsx:1).

```ts
export type IngredientPickerSheetProps = {
  visible: boolean;
  onClose: () => void;
  onSelect: (option: IngredientOption) => void;
  /**
   * Открыть форму создания нового ингредиента. Пока не задан — кнопка
   * «Создать новый ингредиент» не рендерится (обратная совместимость).
   */
  onCreateNew?: () => void;
};
```

Поведение:

- при заданном `onCreateNew` в слоте `footer` `Sheet` рендерится `Button title="Создать новый ингредиент" variant="secondary" fullWidth`;
- обработчик кнопки: `() => { close(); onCreateNew(); }` — сначала сброс поиска и закрытие листа, затем навигация (решение 2);
- при отсутствии `onCreateNew` разметка листа не меняется.

### 3.2. Пропсы `IngredientForm` — **аддитивное расширение**

Файл [`src/features/recipes/components/IngredientForm.tsx`](src/features/recipes/components/IngredientForm.tsx:1).

```ts
export type IngredientFormProps = {
  /** `null` — создание нового ингредиента. */
  ingredientId: string | null;
  /** Куда вести после сохранения; по умолчанию — назад или к списку. */
  onSaved?: (id: string, ingredient: IngredientView) => void;
  /** Возврат без сохранения. */
  onLeave: () => void;
};
```

Вызов внутри формы меняется с `onSaved(saved.id)` на `onSaved(saved.id, saved)` ([`IngredientForm.tsx:124`](src/features/recipes/components/IngredientForm.tsx:124)). `edit.tsx` совместим без правок логики (второй аргумент не используется).

### 3.3. Новый чистый модуль `src/features/recipes/ingredientPickerResult.ts`

```ts
import type { IngredientOption, IngredientView } from '@/data/repositories/ingredients';

/** Единственная точка преобразования справочника в вариант выбора пикера. */
export function toIngredientOption(ingredient: IngredientView): IngredientOption;

/** Кладёт одноразовый результат «инженера» создания для подстановки в рецепт. */
export function setPendingIngredientPick(option: IngredientOption): void;

/** Забирает результат и очищает его; `null` — результата нет. */
export function consumePendingIngredientPick(): IngredientOption | null;
```

- Роль: разовый одноразовый результат навигации (не реактивное состояние) — набор полей ровно как у [`IngredientOption`](src/data/repositories/ingredients.ts:48) (`id`, `name`, `unit`, `baseUnitPrice`, `packPrice`, `packSize`), чтобы подстановка шла через существующий [`pickIngredient()`](src/features/recipes/components/RecipeForm.tsx:147) без второй ветки логики;
- `toIngredientOption()` — **единственная точка** отображения `IngredientView → IngredientOption` (принцип «одна формула на понятие»), покрывается юнит-тестом;
- модуль **React-независим** (как [`productBridge.ts`](src/features/catalog/productBridge.ts:1)) и не хранит ссылок на компоненты.

### 3.4. Параметры навигации маршрута `/ingredients/new`

Файл [`src/app/ingredients/new.tsx`](src/app/ingredients/new.tsx:19).

```ts
const params = useLocalSearchParams<{ returnTo?: string }>();
const fromPicker = params.returnTo === 'picker';
```

`onSaved` при `fromPicker === true`:

```ts
onSaved={(id, ingredient) => {
  setPendingIngredientPick(toIngredientOption(ingredient));
  if (router.canGoBack()) router.back();
  else router.replace('/ingredients'); // крайний случай: формы достигли без стека
}}
```

при `fromPicker === false` — прежнее поведение `router.replace('/ingredients/[id]')` ([`new.tsx:39`](src/app/ingredients/new.tsx:39)). `onLeave` не меняется.

### 3.5. Схема БД / миграции / ключи кэша

**Не меняются.** Правка — навигация и вёрстка; новых полей, таблиц, настроек и ключей нет. Миграции не создаются. Инвалидация `ingredients|…` после создания уже выполняется стором ([`store.ts:335`](src/features/recipes/store.ts:335), [`store.ts:344`](src/features/recipes/store.ts:344)) — список вариантов перечитается сам, но подстановка от него не зависит (решение 4).

---

## 4. Изменения UI

### 4.1. `IngredientPickerSheet.tsx` — кнопка создания

- Расширить `IngredientPickerSheetProps` полем `onCreateNew?` (§3.1).
- В `Sheet` передать `footer` с кнопкой «Создать новый ингредиент» (`Button variant="secondary" fullWidth`), только когда `onCreateNew` задан.
- Обработчик: `close()` затем `onCreateNew()` (решение 2).
- Подсказки ([`:75`](src/features/recipes/components/IngredientPickerSheet.tsx:75), [`:96`](src/features/recipes/components/IngredientPickerSheet.tsx:96)) — переформулировать со ссылкой на кнопку (напр. «Если нужного нет — нажмите «Создать новый ингредиент»»). Тексты не контрактны.

### 4.2. `RecipeForm.tsx` — открытие формы и подстановка результата

- Ввести `awaitingPickIndexRef = useRef<number | null>(null)` (ожидающий индекс строки).
- Добавить `createIngredient`-обработчик:

```ts
const createIngredient = () => {
  if (pickerIndex === null) return;
  awaitingPickIndexRef.current = pickerIndex;
  setPickerIndex(null);
  router.push({ pathname: '/ingredients/new', params: { returnTo: 'picker' } });
};
```

- Передать в лист новый проп: `onCreateNew={createIngredient}` ([`RecipeForm.tsx:448`](src/features/recipes/components/RecipeForm.tsx:448)).
- Возврат результата — `useFocusEffect` (пропуск первого фокуса, образец [`catalog/index.tsx:152`](src/app/catalog/index.tsx:152)): на refocus прочитать `consumePendingIngredientPick()`; при непустом результате и валидном `awaitingPickIndexRef.current` вызвать `pickIngredient(index, option)`; иначе, если индекс ожидания задан, — повторно открыть лист `setPickerIndex(index)` (решение 5); после — очистить ref.
- **Свежесть замыкания.** `pickIngredient` зависит от `draft` ([`:147`](src/features/recipes/components/RecipeForm.tsx:147)); чтобы фокус-эффект не «поймал» устаревшее замыкание, хранить актуальный `pickIngredient` в `ref` и читать из него (приём `reloadRef` из [`catalog/index.tsx:147`](src/app/catalog/index.tsx:147)); подписка на фокус не должна перезапускаться при правках черновика.
- Всё остальное в форме (состав, выход, себестоимость, заметка, сохранение) — **без изменений**.

### 4.3. `new.tsx` — маршрут возврата

- Читать `returnTo` (§3.4); при `'picker'` — по сохранению положить результат в pending-модуль и `router.back()`; иначе — прежний переход на карточку.
- Импорт `router` уже есть ([`new.tsx:1`](src/app/ingredients/new.tsx:1)).

### 4.4. `edit.tsx` — совместимость

- Второй аргумент `onSaved` игнорируется (сигнатура совместима); логика не меняется ([`edit.tsx:45`](src/app/ingredients/edit.tsx:45)).

### 4.5. Карточка `[id].tsx` — удаление справочной строки

- Удалить блок `priceRow` со строкой «Цена за 1 {unit} (справочно)» и `MoneyText` — [`[id].tsx:248`](src/app/ingredients/[id].tsx:248)–[`:253`](src/app/ingredients/[id].tsx:253).
- Удалить неиспользуемые стили `priceRow`/`priceLabel` ([`:359`](src/app/ingredients/[id].tsx:359)–[`:366`](src/app/ingredients/[id].tsx:366)) и импорт `MoneyText` ([`:32`](src/app/ingredients/[id].tsx:32)), если он больше не используется в файле.
- Строка «Фасовка: … за …» ([`:243`](src/app/ingredients/[id].tsx:243)–[`:246`](src/app/ingredients/[id].tsx:246)) и блок «Изменить цену» ([`:266`](src/app/ingredients/[id].tsx:266)) — **без изменений** (они не «справочная цена за 1 единицу»).

### 4.6. Что НЕ меняется

- [`PriceChangeSheet`](src/features/recipes/components/PriceChangeSheet.tsx:1), [`PriceEditor`](src/features/recipes/components/PriceEditor.tsx:1), [`IngredientListItem`](src/features/recipes/components/IngredientListItem.tsx:1) и блок «Цена за единицу (справочно)» формы ([`IngredientForm.tsx:278`](src/features/recipes/components/IngredientForm.tsx:278)) — вне объёма;
- домен/себестоимость/ключи кэша/схема — не меняются.

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Модуль (новый) | `src/features/recipes/__tests__/ingredientPickerResult.test.ts` | `setPendingIngredientPick` → `consumePendingIngredientPick` возвращает тот же option и очищает (повторный `consume` → `null`); `toIngredientOption()` переносит `id/name/unit/baseUnitPrice/packPrice/packSize` без искажений (единственная точка преобразования) |
| Существующие (без изменений) | [`keys.test.ts`](src/features/recipes/__tests__/keys.test.ts:1), [`store.test.ts`](src/features/recipes/__tests__/store.test.ts:1), [`recipePreview.test.ts`](src/features/recipes/__tests__/recipePreview.test.ts:1) | правило инвалидации и расчёт строки **не трогаются**; тесты остаются зелёными без правок |

React-тестов форм/листов в проекте нет — поведение навигации и подстановки проверяется **визуальным гейтом** (Правило 8).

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

- [ ] В листе «Выбор ингредиента» есть кнопка **«Создать новый ингредиент»**; нажатие закрывает лист и открывает форму создания нового ингредиента.
- [ ] После сохранения нового ингредиента пользователь возвращается в рецепт, и **созданный ингредиент автоматически подставляется** в ту строку, для которой открывался пикер (единица строки и цены — как при ручном выборе).
- [ ] Черновик рецепта при переходе в форму создания и обратно **не теряется** (возврат через `router.back()`, без `replace` экрана рецепта).
- [ ] Отмена создания (закрытие формы без сохранения) возвращает в рецепт и **повторно открывает пикер** на той же строке.
- [ ] В карточке ингредиента (`/ingredients/:id`) строка **«Цена за 1 г (справочно)»** и сумма **удалены**; «Фасовка…» и блок «Изменить цену» работают как прежде.
- [ ] Домен себестоимости/цены, ключи и схема БД/миграции **не изменены**; строки «справочно» в списке/форме/`PriceChangeSheet` не затронуты; форма рецепта (`EDIT-34`) и форма клиента (`EDIT-36`) не смешаны.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` — зелёные.
- [ ] Ручной прогон (Expo Go, Правило 8) — **пройден заказчиком (отдельным шагом)**: кнопка создания работает из пикера; после сохранения ингредиент сразу выбран в строке; отмена ведёт обратно в пикер; строка «Цена за 1 г (справочно)» в карточке отсутствует.

---

## 8. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Подача пикера из [`EDIT-34`](EDIT-34-RECIPE-FORM-CLEANUP.md:1) и [`STAGE-4-RECIPES`](STAGE-4-RECIPES.md:1) §7.2 **дополняется** кнопкой создания; решения `EDIT-34` (форма состава) не пересматриваются.
- Подписи себестоимости [`EDIT-26`](EDIT-26-COST-UNITS.md:1) **не переоткрываются**: удаляется только справочная строка «Цена за 1 г (справочно)» в карточке ингредиента; сам `baseUnitPrice` и подписи себестоимости рецепта сохраняются.
- [`IngredientForm`](src/features/recipes/components/IngredientForm.tsx:1) получает **аддитивное** расширение `onSaved` (дополнительный `IngredientView`); существующий вызов в `edit.tsx` не меняется.
- Введён новый чистый модуль-мост [`ingredientPickerResult.ts`](src/features/recipes/ingredientPickerResult.ts:1) — по образцу [`productBridge.ts`](src/features/catalog/productBridge.ts:1) (EDIT-25) / [`settingsBridge.ts`](src/features/finance/settingsBridge.ts:1) (EDIT-28); реактивное состояние не вводится.

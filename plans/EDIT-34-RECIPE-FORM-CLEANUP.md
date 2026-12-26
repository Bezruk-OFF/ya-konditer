# Правка №5 пакета. Рецепт: чистка формы состава (отступ кнопки, удаление заголовков/строк, сумма в строку с единицами)

> Спецификация правки `EDIT-34` третьего пакета UI-REVAMP (строка реестра [`plans/UI-REVAMP.md`](UI-REVAMP.md:72)). Развивает редактор рецепта [этапа 4](STAGE-4-RECIPES.md) (фаза 4, §7.2) и **уточняет подачу только формы состава**. Ниже — границы, решения, контракты и приёмка, **не реализация**.

> **Статус: готова (цикл завершён 2026-12-26).** Дата: 2026-12-26. Роль реализации: **Сode ui** (только визуальный слой). Задача чисто вёрстки — домен/себестоимость/схема **не** затрагиваются. Цель: убрать «шумные» заголовки и строки-метки в карточке состава, увести слова-метки в плейсхолдеры полей, развести кнопку «Добавить ингредиент» от карточек и поставить итоговую сумму строки в одну строку с кнопками единиц.

> **Завершение цикла (2026-12-26).** Реализовано в режиме **Сode ui** (только вёрстка). Визуальный гейт по Правилу 8 — **пройден заказчиком, с корректировками**: итоговая компоновка карточки ингредиента пересмотрена относительно §2 п. 7 — см. блок **РЕВИЗИЯ §2.7** в §2 и пометку в §8. Проверки: `npx tsc --noEmit` — 0, `npx expo lint` — 0, `npm test` — **87 suites / 1629 tests passed**. Домен/схема/миграции не менялись — правка чисто вёрстки.

> **Связи.** Задание — [`plans/TASK-UI-REVAMP-3.md`](TASK-UI-REVAMP-3.md:286) §5 «EDIT-34», §7 (открытые вопросы). Образцы формата и подачи: [`plans/EDIT-32-FINANCE-CLEANUP.md`](EDIT-32-FINANCE-CLEANUP.md:1) (чистка формы), [`plans/EDIT-26-COST-UNITS.md`](EDIT-26-COST-UNITS.md:1) (единицы/себестоимость в рецепте). Реестр и «Правила работы» (Правило 8 — визуальный гейт, Правило 9 — одна спецификация на вызов архитектора) — [`plans/UI-REVAMP.md`](UI-REVAMP.md:6).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go; только после подтверждения выполняются проверки (§6).

> **Не переоткрывает завершённые циклы.** Правка **не трогает** домен себестоимости ([`src/domain/cost.ts`](src/domain/cost.ts:1)), подписи и значения блока «Себестоимость и рекомендуемая цена» ([`RecipeForm.tsx:371`](src/features/recipes/components/RecipeForm.tsx:371), правка [`EDIT-26`](EDIT-26-COST-UNITS.md:1) — завершена), пикер ингредиентов ([`EDIT-35`](TASK-UI-REVAMP-3.md:300) — отдельная задача) и форму клиента ([`EDIT-36`](TASK-UI-REVAMP-3.md:311) — отдельная задача). Меняется **только компоновка** карточки состава и строки ингредиента.

---

## 1. Границы и цель (in scope / out of scope)

**Сквозной сценарий.** Кондитер открывает рецепт изделия. В карточке состава нет заголовка «Состав на один замес» и пояснения под ним — сразу идёт список ингредиентов. У каждой строки нет заголовка «Ингредиент 1, 2, 3…», нет строк-меток «Количество», «Отход, %», «Единица количества», «Стоимость строки с отходом»: слова «Количество» и «Отход, %» видны прямо в полях (плейсхолдеры), кнопки единиц (`кг г л мл шт`) остаются, а стоимость строки стоит **в одну строку** с этими кнопками. Под карточками — кнопка «Добавить ингредиент» с заметным отступом от нижней карточки.

**Текущее состояние (проверено по коду):**

- **Кнопка «Добавить ингредиент»** — [`RecipeForm.tsx:312`](src/features/recipes/components/RecipeForm.tsx:312): `Button` идёт сразу за блоком `draft.items.map(...)` внутри карточки состава; собственного отступа у кнопки нет, а `items` имеет только `gap` между строками ([`RecipeForm.tsx:508`](src/features/recipes/components/RecipeForm.tsx:508) `items: { gap: spacing.md }`) — поэтому кнопка **прижата** к нижней карточке состава. `Button` поддерживает проп `style` ([`Button.tsx:25`](src/ui/Button.tsx:25), применяется последним в стеке стилей [`Button.tsx:57`](src/ui/Button.tsx:57)).
- **Заголовок «Состав на один замес»** — [`RecipeForm.tsx:272`](src/features/recipes/components/RecipeForm.tsx:272) (`styles.blockTitle`), **подсказка** под ним — [`RecipeForm.tsx:273`](src/features/recipes/components/RecipeForm.tsx:273)–[`276`](src/features/recipes/components/RecipeForm.tsx:276) (`styles.hint`, текст «Что и сколько идёт на один замес…»). Стили `blockTitle` ([`RecipeForm.tsx:505`](src/features/recipes/components/RecipeForm.tsx:505)) и `hint` ([`RecipeForm.tsx:506`](src/features/recipes/components/RecipeForm.tsx:506)) **используются и в других блоках** (выход, себестоимость, заметка) — их не удаляем.
- **Пустое состояние состава** — [`RecipeForm.tsx:279`](src/features/recipes/components/RecipeForm.tsx:279): «Состав пока пуст — добавьте первый ингредиент ниже.» (рендерится только при `items.length === 0`).
- **Заголовок «Ингредиент N»** — [`RecipeItemRow.tsx:63`](src/features/recipes/components/RecipeItemRow.tsx:63) внутри `header` вместе с кнопкой «Убрать» ([`RecipeItemRow.tsx:64`](src/features/recipes/components/RecipeItemRow.tsx:64)); `header` — `flexDirection: 'row'`, `justifyContent: 'space-between'` ([`RecipeItemRow.tsx:186`](src/features/recipes/components/RecipeItemRow.tsx:186)). `index` также используется в `accessibilityLabel` ([`RecipeItemRow.tsx:61`](src/features/recipes/components/RecipeItemRow.tsx:61), [`RecipeItemRow.tsx:66`](src/features/recipes/components/RecipeItemRow.tsx:66)).
- **Метки полей** — [`RecipeItemRow.tsx:106`](src/features/recipes/components/RecipeItemRow.tsx:106) `label="Количество"` (плейсхолдер «Например, 250» — [`RecipeItemRow.tsx:110`](src/features/recipes/components/RecipeItemRow.tsx:110)), [`RecipeItemRow.tsx:117`](src/features/recipes/components/RecipeItemRow.tsx:117) `label="Отход, %"` (плейсхолдер «0» — [`RecipeItemRow.tsx:119`](src/features/recipes/components/RecipeItemRow.tsx:119), `hint="Потери при обработке"` — [`RecipeItemRow.tsx:122`](src/features/recipes/components/RecipeItemRow.tsx:122)).
- **Строка «Единица количества»** — [`RecipeItemRow.tsx:130`](src/features/recipes/components/RecipeItemRow.tsx:130) (`styles.unitLabel`), ниже — ряд кнопок единиц ([`RecipeItemRow.tsx:131`](src/features/recipes/components/RecipeItemRow.tsx:131)–[`155`](src/features/recipes/components/RecipeItemRow.tsx:155)).
- **Строка «Стоимость строки с отходом»** — [`RecipeItemRow.tsx:163`](src/features/recipes/components/RecipeItemRow.tsx:163)–[`170`](src/features/recipes/components/RecipeItemRow.tsx:170): `costRow` (`row`, `space-between`) — подпись слева, значение `MoneyText`/«—» справа.
- **`Field`** — `label` **обязателен** ([`Field.tsx:9`](src/ui/Field.tsx:9), рендерится всегда [`Field.tsx:32`](src/ui/Field.tsx:32)); `placeholder` **поддерживается** ([`Field.tsx:17`](src/ui/Field.tsx:17), прокидывается в `TextInput` [`Field.tsx:36`](src/ui/Field.tsx:36)); `placeholderTextColor={styles.input.color}` ([`Field.tsx:45`](src/ui/Field.tsx:45)) — placeholder того же цвета, что и введённый текст (`cocoa900`, [`Field.tsx:72`](src/ui/Field.tsx:72)), **не приглушён**.

**Объём правки (in scope):**

- **`RecipeForm.tsx`** ([`RecipeForm.tsx`](src/features/recipes/components/RecipeForm.tsx:1)): убрать заголовок «Состав на один замес» ([`272`](src/features/recipes/components/RecipeForm.tsx:272)) и подсказку под ним ([`273`](src/features/recipes/components/RecipeForm.tsx:273)); задать отступ кнопки «Добавить ингредиент» ([`312`](src/features/recipes/components/RecipeForm.tsx:312)) от карточек;
- **`RecipeItemRow.tsx`** ([`RecipeItemRow.tsx`](src/features/recipes/components/RecipeItemRow.tsx:1)): убрать заголовок «Ингредиент N» ([`63`](src/features/recipes/components/RecipeItemRow.tsx:63)); перенести слова «Количество» и «Отход, %» из `label` в `placeholder` ([`106`](src/features/recipes/components/RecipeItemRow.tsx:106)/[`117`](src/features/recipes/components/RecipeItemRow.tsx:117)); убрать строку-заголовок «Единица количества» ([`130`](src/features/recipes/components/RecipeItemRow.tsx:130)); убрать строку-подпись «Стоимость строки с отходом» ([`164`](src/features/recipes/components/RecipeItemRow.tsx:164)); поставить стоимость в одну строку с кнопками единиц;
- **`Field.tsx`** ([`Field.tsx`](src/ui/Field.tsx:1)): сделать `label` **опциональным** и приглушить цвет плейсхолдера — **аддитивное** изменение общего компонента (см. §2, решение 5);
- тесты — только при необходимости (см. §5); отдельных React-тестов формы нет — приёмка визуальным гейтом.

**Вне объёма (out of scope):**

- **домен себестоимости** ([`src/domain/cost.ts`](src/domain/cost.ts:1)) и расчёт строки — **не пересматриваются**; `lineCost` по-прежнему приходит из [`draftItemLineCost()`](src/features/recipes/recipePreview.ts:34) ([`RecipeForm.tsx:289`](src/features/recipes/components/RecipeForm.tsx:289));
- **значения/подписи блока «Себестоимость и рекомендуемая цена»** ([`RecipeForm.tsx:371`](src/features/recipes/components/RecipeForm.tsx:371)) — не меняются (правка [`EDIT-26`](EDIT-26-COST-UNITS.md:1));
- **пикер ингредиентов** ([`IngredientPickerSheet`](src/features/recipes/components/IngredientPickerSheet.tsx:1)) — [`EDIT-35`](TASK-UI-REVAMP-3.md:300), отдельная задача; **форма клиента** — [`EDIT-36`](TASK-UI-REVAMP-3.md:311), отдельная задача;
- **контракт пропсов `RecipeItemRow`** — **не меняется** (см. §3);
- **валидация и модель черновика** ([`recipeDraft.ts`](src/features/recipes/recipeDraft.ts:1)) — не меняются; **схема БД и миграции** — не меняются.

---

## 2. Ключевые решения и обоснования

1. **Отступ кнопки «Добавить ингредиент» — `marginTop: spacing.md` через проп `style` кнопки.** `Button` уже принимает `style` ([`Button.tsx:25`](src/ui/Button.tsx:25)) и применяет его последним ([`Button.tsx:57`](src/ui/Button.tsx:57)), поэтому обёртка `View` не нужна: `style={{ marginTop: spacing.md }}`. Величина **`spacing.md`** выбрана не случайно — она равна `gap` между строками состава ([`RecipeForm.tsx:508`](src/features/recipes/components/RecipeForm.tsx:508)) и вертикальному ритму карточек ([`RecipeForm.tsx:497`](src/features/recipes/components/RecipeForm.tsx:497) `content: { gap: spacing.md }`), так что кнопка «отходит» от списка тем же шагом, что и строки друг от друга. Альтернатива (обёртка в `View` с `marginTop`) отклонена как лишний узел.

2. **Заголовок «Состав на один замес» и подсказка под ним удаляются целиком.** Удаляется `Text` заголовка ([`RecipeForm.tsx:272`](src/features/recipes/components/RecipeForm.tsx:272)) и `Text` подсказки ([`RecipeForm.tsx:273`](src/features/recipes/components/RecipeForm.tsx:273)–[`276`](src/features/recipes/components/RecipeForm.tsx:276)). Стили `blockTitle`/`hint` **остаются** — они используются в блоках «Выход за один замес» ([`RecipeForm.tsx:321`](src/features/recipes/components/RecipeForm.tsx:321)), «Себестоимость…» ([`RecipeForm.tsx:372`](src/features/recipes/components/RecipeForm.tsx:372)) и «Заметка к рецепту» ([`RecipeForm.tsx:432`](src/features/recipes/components/RecipeForm.tsx:432)). Пустое состояние «Состав пока пуст — добавьте первый ингредиент ниже.» ([`RecipeForm.tsx:279`](src/features/recipes/components/RecipeForm.tsx:279)) — **сохраняется** (это условное пустое состояние, а не подсказка под заголовком; без него пустая карточка выглядит «сломанной»).

3. **Заголовок «Ингредиент N» убирается; кнопка «Убрать» остаётся и прижимается вправо.** Удаляется только `Text` «Ингредиент {index+1}» ([`RecipeItemRow.tsx:63`](src/features/recipes/components/RecipeItemRow.tsx:63)). Так как в `header` после удаления остаётся **один** ребёнок, `justifyContent: 'space-between'` ([`RecipeItemRow.tsx:188`](src/features/recipes/components/RecipeItemRow.tsx:188)) прижмёт кнопку «Убрать» **влево** — нужно либо сменить на `justifyContent: 'flex-end'`, либо задать кнопке `alignSelf: 'flex-end'`. Рекомендация: **`justifyContent: 'flex-end'`** у `header` (минимальная правка, семантика «одна кнопка справа»). Стиль `index` ([`RecipeItemRow.tsx:192`](src/features/recipes/components/RecipeItemRow.tsx:192)) становится неиспользуемым — удаляется. Проп `index` **остаётся** в контракте: он нужен для `accessibilityLabel` ([`RecipeItemRow.tsx:61`](src/features/recipes/components/RecipeItemRow.tsx:61), [`RecipeItemRow.tsx:66`](src/features/recipes/components/RecipeItemRow.tsx:66)) — нумерация строк для скринридера сохраняется, хотя визуально заголовка нет.

4. **Слова-метки «Количество» и «Отход, %» уходят в `placeholder` соответствующих полей.** Поле количества: `label="Количество"` ([`RecipeItemRow.tsx:106`](src/features/recipes/components/RecipeItemRow.tsx:106)) убирается, `placeholder` становится **«Количество»** (текущий «Например, 250» — [`RecipeItemRow.tsx:110`](src/features/recipes/components/RecipeItemRow.tsx:110) — заменяется). Поле отхода: `label="Отход, %"` ([`RecipeItemRow.tsx:117`](src/features/recipes/components/RecipeItemRow.tsx:117)) убирается, `placeholder` становится **«Отход, %»** (текущий «0» — [`RecipeItemRow.tsx:119`](src/features/recipes/components/RecipeItemRow.tsx:119) — заменяется). `hint="Потери при обработке"` ([`RecipeItemRow.tsx:122`](src/features/recipes/components/RecipeItemRow.tsx:122)) **сохраняется** — это пояснение, а не строка-метка. Тексты плейсхолдеров — ровно «Количество» и «Отход, %» (по формулировке задачи), чтобы слово совпадало с прежним заголовком.

5. **`Field.label` становится опциональным, а цвет плейсхолдера — приглушённым.** Без этого «перенести слово в плейсхолдер» невозможно: `label` сейчас обязателен и рендерится всегда ([`Field.tsx:9`](src/ui/Field.tsx:9), [`Field.tsx:32`](src/ui/Field.tsx:32)). Делаем **аддитивно**: `label?: string`, а `Text` заголовка рендерится только если `label` задан; при отсутствии `label` `accessibilityLabel` берётся из `placeholder` ([`Field.tsx:39`](src/ui/Field.tsx:39)). Дополнительно `placeholderTextColor` меняется с `styles.input.color` ([`Field.tsx:45`](src/ui/Field.tsx:45)) на приглушённый `theme.palette.textMuted` — иначе слово-метка в поле выглядит как уже введённое значение и путает. Это **общее** изменение: все существующие вызовы `Field` передают `label` и цвета не «ломают» (заголовок остаётся, цвет текста `input` не меняется — меняется только цвет плейсхолдера). Риск оценивается как низкий; проверяется визуальным гейтом на всех формах, использующих `Field`.

6. **Строка-заголовок «Единица количества» убирается; кнопки единиц сохраняются.** Удаляется `Text` `styles.unitLabel` ([`RecipeItemRow.tsx:130`](src/features/recipes/components/RecipeItemRow.tsx:130)) вместе со стилем `unitLabel` ([`RecipeItemRow.tsx:218`](src/features/recipes/components/RecipeItemRow.tsx:218)), если он больше нигде в файле не используется. Ряд кнопок единиц ([`RecipeItemRow.tsx:131`](src/features/recipes/components/RecipeItemRow.tsx:131)–[`155`](src/features/recipes/components/RecipeItemRow.tsx:155)) — **без изменений**: выбор единицы остаётся, `accessibilityRole="radio"` ([`RecipeItemRow.tsx:137`](src/features/recipes/components/RecipeItemRow.tsx:137)) и подпись `unitLabel(unit)` ([`RecipeItemRow.tsx:139`](src/features/recipes/components/RecipeItemRow.tsx:139)) сохраняются. Обёртка `unitBlock` ([`RecipeItemRow.tsx:129`](src/features/recipes/components/RecipeItemRow.tsx:129), [`RecipeItemRow.tsx:217`](src/features/recipes/components/RecipeItemRow.tsx:217)) переиспользуется как контейнер строки «единицы + сумма» (решение 7).

7. **Итоговая сумма строки ставится в одну строку с кнопками единиц.** Строка-подпись «Стоимость строки с отходом» ([`RecipeItemRow.tsx:164`](src/features/recipes/components/RecipeItemRow.tsx:164)) убирается; значение (при `lineCost === null` — «—», иначе `MoneyText`, [`RecipeItemRow.tsx:165`](src/features/recipes/components/RecipeItemRow.tsx:165)–[`169`](src/features/recipes/components/RecipeItemRow.tsx:169)) переносится в строку с единицами. Дополнительно подсказка о смысле суммы — **слово «с отходом»** из удаляемой подписи сохраняется рядом с суммой (вариант: маленькая приглушённая подпись «Стоимость» или «Стоимость с отходом» слева от суммы / под суммой). Рекомендация: **подпись «Стоимость с отходом»** мелким приглушённым шрифтом рядом с суммой, чтобы смысл числа не потерялся; если заказчик предпочтёт совсем убрать подпись — допустимо оставить только `MoneyText` (уточняется на визуальном гейте).

**Компоновка строки «единицы + сумма» (решение 7).** Горизонтальный ряд `flexDirection: 'row'`, `alignItems: 'center'`; слева — чипы единиц (`flexWrap: 'wrap'`, `flexShrink: 1`, чтобы длинный набор `кг г л мл шт` переносился и не выдавливал сумму), справа — сумма, прижатая `marginLeft: 'auto'` (в одну строку с чипами, вертикально по центру). Ошибка единицы ([`RecipeItemRow.tsx:156`](src/features/recipes/components/RecipeItemRow.tsx:156)–[`160`](src/features/recipes/components/RecipeItemRow.tsx:160)) остаётся под строкой. Стили `costRow`/`costLabel`/`costPlaceholder` ([`RecipeItemRow.tsx:237`](src/features/recipes/components/RecipeItemRow.tsx:237)–[`244`](src/features/recipes/components/RecipeItemRow.tsx:244)) пересобираются под новый ряд (переименование/слияние — на усмотрение реализации).

**РЕВИЗИЯ §2.7 (2026-12-26, по итогам визуального гейта).** Исходные решения 6–7 выше **сохранены как история** (правило «не удалять выполненные пункты»). Фактическая итоговая компоновка карточки ингредиента, согласованная с заказчиком на визуальном гейте, **отличается** от формулировки решения 7 («сумма строки — в одну строку с кнопками единиц» + видимая подпись «Стоимость с отходом»):

- **верхняя строка:** поле «Количество» + кнопки единиц (`кг г л мл шт`) — кнопки по центру по вертикали относительно поля (`alignSelf: 'center'`);
- **нижняя строка:** поле «Отход, %» + текст «Потери при обработке» рядом (прижат вправо, центрирован по высоте поля через `lineHeight: hitSlopSize`);
- **нижний ряд `footerRow`:** сумма **слева**, кнопка «Удалить» **справа** — итоговая сумма **не** в строке с кнопками единиц;
- видимая подпись «Стоимость с отходом» **убрана**, смысл суммы сохранён в `accessibilityLabel`;
- поля «Количество» и «Отход, %» — **фиксированной ширины** (`inputField` `width: 104`); сумма выровнена по оси числа поля «Количество».

Новая фактическая раскладка зафиксирована в этом блоке и в §8; исходные формулировки решений 6–7 и §1 (сквозной сценарий) остаются без изменений.

```mermaid
flowchart TD
    A[Карточка состава] --> B[Список строк ингредиентов]
    B --> C[Строка: два поля в ряд]
    C --> C1[Поле Количество, плейсхолдер Количество]
    C --> C2[Поле Отход, плейсхолдер Отход %]
    B --> D[Строка единиц и суммы]
    D --> D1[Чипы единиц кг г л мл шт]
    D --> D2[Сумма строки и подпись Стоимость с отходом]
    A --> E[Кнопка Добавить ингредиент с отступом marginTop spacing md]
```

---

## 3. Контракты

### 3.1. Пропсы `RecipeItemRow` — **не меняются**

Файл [`src/features/recipes/components/RecipeItemRow.tsx`](src/features/recipes/components/RecipeItemRow.tsx:1). Набор пропсов ([`RecipeItemRow.tsx:27`](src/features/recipes/components/RecipeItemRow.tsx:27)–[`40`](src/features/recipes/components/RecipeItemRow.tsx:40)) остаётся прежним: `item`, `index`, `lineCost`, `errors`, `disabled`, `onPickIngredient`, `onChangeQty`, `onChangeUnit`, `onChangeWaste`, `onRemove`.

- `index` **сохраняется** (используется в `accessibilityLabel` строки и кнопки «Убрать», [`RecipeItemRow.tsx:61`](src/features/recipes/components/RecipeItemRow.tsx:61)/[`66`](src/features/recipes/components/RecipeItemRow.tsx:66)) — вызов на экране ([`RecipeForm.tsx:284`](src/features/recipes/components/RecipeForm.tsx:284)) не меняется;
- `lineCost` семантику не меняет: копейки стоимости строки без деления на выход, `null` — строка неполна ([`RecipeItemRow.tsx:30`](src/features/recipes/components/RecipeItemRow.tsx:30)).

### 3.2. Пропсы `Field` — **аддитивное расширение**

Файл [`src/ui/Field.tsx`](src/ui/Field.tsx:1).

```ts
export type FieldProps = {
  /** Заголовок поля. Необязателен: метка может жить в `placeholder`. */
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: () => void;
  hint?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
  multiline?: boolean;
};
```

Поведение:

- `label` при передаче рендерится как прежде (заголовок + `*` при `required`) — обратная совместимость для всех существующих вызовов;
- при отсутствии `label` строка заголовка **не рендерится**; `accessibilityLabel` берётся из `placeholder` (fallback), чтобы поле без видимого заголовка оставалось озвучиваемым;
- `placeholderTextColor` — приглушённый (`theme.palette.textMuted`), а не цвет введённого текста ([`Field.tsx:45`](src/ui/Field.tsx:45)).

### 3.3. Схема БД / миграции

**Не меняются.** Правка — только вёрстка; новых полей, таблиц и настроек нет. Миграции не создаются.

---

## 4. Изменения UI

### 4.1. `RecipeForm.tsx` — карточка состава

- Удалить `Text` заголовка «Состав на один замес» ([`RecipeForm.tsx:272`](src/features/recipes/components/RecipeForm.tsx:272)) и `Text` подсказки ([`RecipeForm.tsx:273`](src/features/recipes/components/RecipeForm.tsx:273)–[`276`](src/features/recipes/components/RecipeForm.tsx:276)).
- Пустое состояние ([`RecipeForm.tsx:278`](src/features/recipes/components/RecipeForm.tsx:278)–[`281`](src/features/recipes/components/RecipeForm.tsx:281)) — сохранить как есть.
- Кнопке «Добавить ингредиент» ([`RecipeForm.tsx:312`](src/features/recipes/components/RecipeForm.tsx:312)–[`317`](src/features/recipes/components/RecipeForm.tsx:317)) задать `style={{ marginTop: spacing.md }}` (решение 1) — отступ от блока строк состава.
- Остальные блоки («Выход за один замес», «Себестоимость и рекомендуемая цена», «Заметка к рецепту», кнопка сохранения) — **без изменений**.
- Стили `blockTitle`/`hint` ([`RecipeForm.tsx:505`](src/features/recipes/components/RecipeForm.tsx:505)/[`506`](src/features/recipes/components/RecipeForm.tsx:506)) — **не удалять** (используются в других блоках).

### 4.2. `RecipeItemRow.tsx` — строка состава

- Удалить `Text` «Ингредиент {index+1}» ([`RecipeItemRow.tsx:63`](src/features/recipes/components/RecipeItemRow.tsx:63)); `header` ([`RecipeItemRow.tsx:62`](src/features/recipes/components/RecipeItemRow.tsx:62)) сохранить для кнопки «Убрать», сменив `justifyContent` на `'flex-end'` ([`RecipeItemRow.tsx:188`](src/features/recipes/components/RecipeItemRow.tsx:188)); стиль `index` ([`RecipeItemRow.tsx:192`](src/features/recipes/components/RecipeItemRow.tsx:192)) удалить как неиспользуемый.
- Поле количества ([`RecipeItemRow.tsx:105`](src/features/recipes/components/RecipeItemRow.tsx:105)–[`113`](src/features/recipes/components/RecipeItemRow.tsx:113)): убрать `label` (или передать без него — см. §3.2), `placeholder="Количество"`.
- Поле отхода ([`RecipeItemRow.tsx:116`](src/features/recipes/components/RecipeItemRow.tsx:116)–[`125`](src/features/recipes/components/RecipeItemRow.tsx:125)): убрать `label`, `placeholder="Отход, %"`; `hint="Потери при обработке"` ([`RecipeItemRow.tsx:122`](src/features/recipes/components/RecipeItemRow.tsx:122)) сохранить.
- Блок единиц ([`RecipeItemRow.tsx:129`](src/features/recipes/components/RecipeItemRow.tsx:129)): удалить `Text` «Единица количества» ([`RecipeItemRow.tsx:130`](src/features/recipes/components/RecipeItemRow.tsx:130)); ряд кнопок единиц ([`RecipeItemRow.tsx:131`](src/features/recipes/components/RecipeItemRow.tsx:131)–[`155`](src/features/recipes/components/RecipeItemRow.tsx:155)) оставить; ошибка единицы ([`RecipeItemRow.tsx:156`](src/features/recipes/components/RecipeItemRow.tsx:156)) — под рядом.
- Удалить `costRow` с подписью «Стоимость строки с отходом» ([`RecipeItemRow.tsx:163`](src/features/recipes/components/RecipeItemRow.tsx:163)–[`170`](src/features/recipes/components/RecipeItemRow.tsx:170)); значение (`MoneyText`/«—») перенести в ряд с кнопками единиц (решение 7); рядом — приглушённая подпись «Стоимость с отходом».
- Стили ([`RecipeItemRow.tsx:176`](src/features/recipes/components/RecipeItemRow.tsx:176)–[`246`](src/features/recipes/components/RecipeItemRow.tsx:246)): `unitLabel` ([`218`](src/features/recipes/components/RecipeItemRow.tsx:218)) и `index` ([`192`](src/features/recipes/components/RecipeItemRow.tsx:192)) удаляются; `costRow`/`costLabel`/`costPlaceholder` ([`237`](src/features/recipes/components/RecipeItemRow.tsx:237)–[`244`](src/features/recipes/components/RecipeItemRow.tsx:244)) пересобираются под новый объединённый ряд; `header.justifyContent` → `'flex-end'`.

### 4.3. Что НЕ меняется

- значения/подписи блока себестоимости ([`RecipeForm.tsx:371`](src/features/recipes/components/RecipeForm.tsx:371));
- модель черновика ([`recipeDraft.ts`](src/features/recipes/recipeDraft.ts:1)) и расчёт строки ([`recipePreview.ts`](src/features/recipes/recipePreview.ts:1));
- [`IngredientPickerSheet`](src/features/recipes/components/IngredientPickerSheet.tsx:1) — вне объёма (см. [`EDIT-35`](TASK-UI-REVAMP-3.md:300)).

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Модель (без изменений) | [`src/features/recipes/__tests__/recipePreview.test.ts`](src/features/recipes/__tests__/recipePreview.test.ts:1) | `draftItemLineCost`/`draftCostItems` — **не трогаются** правкой (вёрстка не меняет расчёт); тест остаётся зелёным без правок |
| Модель (отсутствует) | `src/features/recipes/__tests__/recipeDraft.test.ts` | **Файла нет** в проекте (в `__tests__/` только `keys.test.ts`, `recipePreview.test.ts`, `store.test.ts`) — новых тестов не добавляем |

**Приёмка — визуальный гейт (Правило 8).** Правка чисто вёрстки; React-тестов форм/строк в проекте нет. Поведение (плейсхолдеры, отступ кнопки, строка «единицы + сумма», общее изменение `Field`) проверяется **в Expo Go** заказчиком: рецепт с несколькими строками, пустое состояние, длинный набор единиц, суммы/«—». Отдельным шагом прогоняются проверки (§6).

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

- [ ] **Кнопка «Добавить ингредиент»** имеет отступ от нижней карточки состава (`marginTop`), не прижата к ней.
- [ ] Заголовок **«Состав на один замес»** и подсказка (пояснение) под ним **удалены**; пустое состояние состава сохранено.
- [ ] В карточке ингредиента **нет заголовка «Ингредиент 1, 2, 3…»**; кнопка «Убрать» видна (прижата вправо); нумерация для скринридера (`accessibilityLabel`) сохранена.
- [ ] Строки-метки **«Количество»** и **«Отход, %»** **удалены**; слова перенесены в **плейсхолдеры** соответствующих полей; плейсхолдер визуально приглушён и отличим от введённого значения.
- [ ] Строка-заголовок **«Единица количества»** **удалена**; кнопки единиц (`кг` `г` `л` `мл` `шт`) сохранены и работают.
- [ ] Строка-подпись **«Стоимость строки с отходом»** **удалена**; **итоговая сумма строки стоит в одну строку** с кнопками единиц; смысл суммы («с отходом») не потерян.
- [ ] Домен себестоимости, модель черновика, значения/подписи блока себестоимости, схема БД и миграции **не изменены**; пикер ингредиентов и форма клиента не затронуты.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` — зелёные.
- [ ] Ручной прогон (Expo Go, Правило 8) — **пройден заказчиком (отдельным шагом)**: состав без лишних заголовков, кнопка с отступом, метки в полях, единицы и сумма в одной строке; проверены формы, использующие `Field` (заголовки не пропали).

---

## 8. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Подача карточки состава из `STAGE-4-RECIPES` §7.2 (заголовок «Состав на один замес», подсказка, заголовок «Ингредиент N», строки-метки) **пересматривается** настоящей правкой; исходные формулировки этапа остаются историческим следом, ссылка — на `EDIT-34`.
- Решения [`EDIT-26`](EDIT-26-COST-UNITS.md:1) (единицы/себестоимость в рецепте) **не переоткрываются**: меняется только компоновка карточки строки, расчёт и подписи блока себестоимости сохраняются.
- Компонент [`Field`](src/ui/Field.tsx:1) получает **аддитивное** расширение (`label` опционален, приглушённый плейсхолдер) — существующие вызовы не меняются.
- **РЕВИЗИЯ §2.7 (2026-12-26, визуальный гейт):** исходное решение 7 (§2) — «сумма строки в одну строку с кнопками единиц» + видимая подпись «Стоимость с отходом» — **пересмотрено** по решению заказчика. Фактическая компоновка: сумма в нижнем ряду `footerRow` слева, кнопка «Удалить» справа; единицы — в верхней строке с полем «Количество» (`alignSelf: 'center'`); «Потери при обработке» — рядом с полем «Отход, %»; поля «Количество»/«Отход, %» фиксированной ширины (`inputField` `width: 104`); видимая подпись «Стоимость с отходом» убрана — смысл сохранён в `accessibilityLabel`. Формулировки §2 п. 6–7 и §1 сохранены как история; новая раскладка — в блоке **РЕВИЗИЯ §2.7** (§2).

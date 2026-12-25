# Правка №20. Клавиатура «улетает» страницу в мастере заказа (регрессия) + заметка в PaymentSheet

> Спецификация правки №20 реестра [UI-REVAMP](UI-REVAMP.md:1) (строка третьего пакета, `EDIT-27`). Чинит **общий дефект раскладки** экранов с формами: при фокусе на поле содержимое уезжает за верхний/нижний край, поле ввода и хвост формы недоступны. Проявления: мастер «Новый заказ» (шаги 1–3) и нижняя форма доплаты [`PaymentSheet`](../src/features/orders/components/PaymentSheet.tsx:1). Ниже — границы, первопричина, решение и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-25.
>
> **Связи и цель.** Правка UI (регрессия), роль реализации — **Сode ui**. Связана с [`EDIT-22`](EDIT-22-PAYMENT-KEYBOARD.md:1) (предыдущая правка по клавиатуре в `PaymentSheet`), [`EDIT-21`](EDIT-21-ORDER-WIZARD.md:1) и [`EDIT-24`](EDIT-24-BOTTOM-SAFE-AREA.md:1) (структура мастера, футер + inset). **Перекрёстная ссылка на наблюдение из `EDIT-26`** ([`plans/UI-REVAMP.md`](UI-REVAMP.md:85)): фаза Сode ui `EDIT-26` не смогла проверить смену единицы `кг↔г`, потому что **поля количества/единицы позиции недоступны** — это **тот же дефект** (клавиатура уводит страницу), учитывается как дополнительное проявление (в списке затронутых мест ниже). Связанный код для навигации: [`src/features/orders/components/OrderWizard.tsx:282`](../src/features/orders/components/OrderWizard.tsx:282), [`src/app/order/new.tsx:35`](../src/app/order/new.tsx:35).
>
> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go (Expo Go SDK 58: выставьте `"platform": "android"` при запуске, т.к. в проекте нет каталога `android/` — `softwareKeyboardLayoutMode` настраивается только в native-сборке). Только после подтверждения выполняются проверки (§5). При корректировках цикл повторяется с визуального гейта.
>
> **Не переоткрывает завершённые циклы молча.** Пункт `EDIT-22` **пересматривается** явной пометкой со ссылкой на эту спецификацию (§7): его решение (обернуть содержимое `PaymentSheet` в `KeyboardAvoidingView`+`ScrollView` с `maxHeight: '91%'`) **сохраняется как задел**, но не является достаточным — см. первопричину ниже. `EDIT-22` из реестра не удаляется (правило проекта «не удалять выполненные пункты»).

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер оформляет заказ в мастере и вводит значения в поля. При фокусе на **любом** поле (шаги 1–3) содержимое мастера **не уезжает** за пределы экрана: вводимое поле видно, шапка/строка «Итого»/кнопка «Далее» («Сохранить заказ») доступны. В окне «Добавить оплату» поле **«Заметка»** доступно и не перекрыто.

**Текущее состояние (проверено по актуальному коду):**

**Мастер «Новый заказ»** ([`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:272)–415):

- структура — `SafeAreaView(flex:1)` → `KeyboardAvoidingView(style={styles.keyboard})` → `ScrollView` (тело) **+ футер как СОСЕД ScrollView** внутри того же `KeyboardAvoidingView` ([`OrderWizard.tsx:287`](../src/features/orders/components/OrderWizard.tsx:287), [`OrderWizard.tsx:376`](../src/features/orders/components/OrderWizard.tsx:376));
- `behavior` — `height` на Android ([`OrderWizard.tsx:285`](../src/features/orders/components/OrderWizard.tsx:285)); `styles.keyboard` = `{ flex: 1 }` ([`OrderWizard.tsx:453`](../src/features/orders/components/OrderWizard.tsx:453)); `styles.screen` = `{ flex:1 }` ([`OrderWizard.tsx:452`](../src/features/orders/components/OrderWizard.tsx:452));
- **ScrollView тела НЕ имеет `flex: 1`** — ни в JSX ([`OrderWizard.tsx:287`](../src/features/orders/components/OrderWizard.tsx:287)–292), ни в стиле `content` ([`OrderWizard.tsx:454`](../src/features/orders/components/OrderWizard.tsx:454): `width:'100%', maxWidth:720, alignSelf:'center', padding…)`. То есть тело — **не сжимаемый flex-элемент** постоянной контентной высоты;
- **футер** — обычный `View` вне ScrollView ([`OrderWizard.tsx:376`](../src/features/orders/components/OrderWizard.tsx:376)), т.е. занимает собственную неподвижную высоту; при поднятой клавиатуре `KeyboardAvoidingView` уменьшает доступную высоту ([`OrderWizard.tsx:283`](../src/features/orders/components/OrderWizard.tsx:283)–286).
- Поля шага изделий ([`WizardSteps.tsx:211`](../src/features/orders/components/wizard/WizardSteps.tsx:211)–246: `items.i.qty`, `items.i.unit`, `items.i.unitPrice`, `items.i.unitCost`) и шага деталей ([`WizardSteps.tsx:334`](../src/features/orders/components/wizard/WizardSteps.tsx:334)–533) — перекрываются/недоступны при клавиатуре (это и есть наблюдение `EDIT-26`).

**`PaymentSheet`** ([`PaymentSheet.tsx`](../src/features/orders/components/PaymentSheet.tsx:124)–216) — результат `EDIT-22`:

- структура — `Modal` → `KeyboardAvoidingView(style={styles.backdrop})` → `View(style={styles.sheet})` → `ScrollView` (всё содержимое) ([`PaymentSheet.tsx:125`](../src/features/orders/components/PaymentSheet.tsx:125)–136);
- `backdrop` = `{ flex:1, justifyContent:'flex-end', backgroundColor: overlay }` ([`PaymentSheet.tsx:232`](../src/features/orders/components/PaymentSheet.tsx:232)–236);
- `sheet` = `{ width:'100%', maxHeight:'91%', flexShrink:1, … }` ([`PaymentSheet.tsx:239`](../src/features/orders/components/PaymentSheet.tsx:239)–246);
- **ScrollView формы НЕ имеет `flex: 1`** — ни в JSX ([`PaymentSheet.tsx:132`](../src/features/orders/components/PaymentSheet.tsx:132)–136), ни в `contentContainerStyle` (`paddingPadding` + `gap`, [`PaymentSheet.tsx:247`](../src/features/orders/components/PaymentSheet.tsx:247)–251);
- при `behavior="height"` на Android ([`PaymentSheet.tsx:129`](../src/features/orders/components/PaymentSheet.tsx:129)) `maxHeight:'91%'` **не уменьшается** при появлении клавиатуры, а ScrollView без `flex:1` внутри `sheet`/KAV не сжимается → **низ содержимого (поле «Заметка» и кнопки) уходит за нижний край** ([`PaymentSheet.tsx:185`](../src/features/orders/components/PaymentSheet.tsx:185)–194 — поле «Заметка»).

**Эталон рабочего паттерна (проверено по коду).** Все формы-экраны с полями используют **одну и ту же** схему: `SafeAreaView(flex:1)` → `KeyboardAvoidingView(flex:1)` → `ScrollView`, и **кнопка сохранения находится ВНУТРИ ScrollView** (в конце контента), а не отдельным фиксированным футером-surface:

- [`RecipeForm.tsx:221`](../src/features/recipes/components/RecipeForm.tsx:221)–231 (`keyboard: flex:1`, `content` c `paddingBottom`);
- [`ClientForm.tsx:372`](../src/features/clients/components/ClientForm.tsx:372)–383;
- [`ProductForm.tsx:275`](../src/features/catalog/components/ProductForm.tsx:275)–284;
- [`IngredientForm.tsx:143`](../src/features/recipes/components/IngredientForm.tsx:143);
- публичный [`Sheet.tsx:109`](../src/ui/Sheet.tsx:109)–135 (KAV→SafeAreaView→ScrollView, футер внутри ScrollView).

Мастер — **единственный** экран, где футер вынесен отдельным фиксированным блоком-соседом, а тело-ScrollView без `flex:1`. Это и отличает его от рабочего паттерна.

**Объём правки (in scope):**

- устранить первопричину — **общий дефект раскладки**: тело-ScrollView без `flex:1` при фиксированном футере-соседе (мастер) и ScrollView без `flex:1` внутри ограниченного по высоте контейнера (`PaymentSheet`);
- мастер шагов 1–3: при фокусе на любом поле страница не уезжает, поле и «Итого»/«Далее» доступны;
- `PaymentSheet`: поле «Заметка» доступно и не перекрыто;
- поля единицы/количества позиции (наблюдение `EDIT-26`) доступны при фокусе;
- свести паттерн клавиатуры/скролла к **единому** (не дублировать разные обёртки).

**Вне объёма (out of scope):**

- домен, расчёты мастера ([`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:1)), валидация — не меняются;
- контракт [`PaymentSheetProps`](../src/features/orders/components/PaymentSheet.tsx:55), [`parsePaymentAmount()`](../src/features/orders/orderCard.ts:256), превью, обработчик платежа — не меняются;
- схема/миграции — не входят;
- содержимое шагов (набор полей) и тексты — не меняются;
- публичный [`Sheet`](../src/ui/Sheet.tsx:54) — не переписывается (служит эталоном);
- `EDIT-21`/`EDIT-24` (удалённый дубль суммы, стиль «Назад», нижний inset футера) — сохраняются.

---

## 2. Ключевые решения и обоснования

1. **Первопричина — фиксированный футер-сосед при не сжимаемом (без `flex:1`) теле-ScrollView в мастере.** Мастер — **единственная** форма, где кнопка действия вынесена из скролла в отдельный `View`-футер ([`OrderWizard.tsx:376`](../src/features/orders/components/OrderWizard.tsx:376)) — это следствие `EDIT-24` (футер прижат к низу для нижнего inset, [`OrderWizard.tsx:377`](../src/features/orders/components/OrderWizard.tsx:377)). Тело-ScrollView ([`OrderWizard.tsx:287`](../src/features/orders/components/OrderWizard.tsx:287)) **не имеет `flex:1`**, поэтому оно не сжимается: при поднятой клавиатуре `KeyboardAvoidingView` с `behavior="height"` уменьшает доступную высоту, но flex-компоновка распределяет её так, что тело «съедает» всё, а футер «не помещается» → уезжает за край; визуально остаётся только строка «Итого» и «Далее». Согласуется с описанием («страница уезжает за верхний край, остаётся „Итог“ и „Далее“»). Рабочие формы (Client/Product/Recipe/Ingredient) этой проблемы не имеют, потому что фуتر у них **внутри** ScrollView (эталон §1).

2. **Первопричина в `PaymentSheet` — ScrollView без `flex:1` внутри ограниченного по высоте контейнера + `maxHeight` не уменьшается под клавиатуру.** `EDIT-22` добавил `KeyboardAvoidingView`+`ScrollView`+`maxHeight:'91%'` ([`PaymentSheet.tsx:127`](../src/features/orders/components/PaymentSheet.tsx:127), [`PaymentSheet.tsx:239`](../src/features/orders/components/PaymentSheet.tsx:239)), и это **уже исправило верх** (поле «Сумма» видно — заказчик подтвердил). Но `ScrollView` ([`PaymentSheet.tsx:132`](../src/features/orders/components/PaymentSheet.tsx:132)) **не имеет `flex:1`**, поэтому внутри `sheet` (ограниченного `maxHeight`) он не «сжимается» до доступной высоты и не прокручивается до конца: контент простирается вниз, а `sheet` прижат к низу (`justifyContent:'flex-end'`) → **низ (поле «Заметка» и кнопки) выходит за нижний край** и остаётся недоступным. Т.е. `EDIT-22` исправил верхнюю границу, но не нижнюю — потому «сумма видна, а заметка — нет».

3. **`EDIT-22` не мог вызвать регрессию мастера — проверено.** `EDIT-22` изменил **только** [`PaymentSheet.tsx`](../src/features/orders/components/PaymentSheet.tsx:1) (в записи журнала: «один файл… публичный `Sheet.tsx` не тронут», [`UI-REVAMP.md`](UI-REVAMP.md:127)); `PaymentSheet` монтируется только в карточке заказа ([`order/[id].tsx:407`](../src/app/order/[id].tsx:407)), а мастер его не использует. Следовательно, дефект мастера — **собственный, давний** (структура футера из `EDIT-24` + тело без `flex:1`), а совпадение по времени — эффект появления. Задача сформулирована как «регрессия после `EDIT-22`» — по коду **это два независимых проявления одного класса** (раскладка при клавиатуре), а не одно изменение.

4. **Единый паттерн: действие — внутри прокручиваемого тела; тело — с `flex:1`.** Решение — привести мастер и `PaymentSheet` к **эталону** (§1): прокручиваемое тело должно иметь `flex:1` (сжиматься под клавиатурой и прокручиваться), а кнопка действия — быть **внутри** прокручиваемого содержимого (в мастере — конец `ScrollView`), как в `ClientForm`/`ProductForm`/`RecipeForm`/`IngredientForm`/`Sheet`. Обоснование: единый паттерн (принцип проекта — «одно понятие — одна реализация»), устранение первопричины, а не латание поля. Это **пересмотр** локального решения `EDIT-24` о вынесенном футере мастера (см. §7).

5. **`behavior`: сохранить рабочий `padding` (iOS) / `height` (Android).** Все формы проекта — включая рабочие — используют `Platform.OS === 'ios' ? 'padding' : 'height'` ([`OrderWizard.tsx:285`](../src/features/orders/components/OrderWizard.tsx:285), [`PaymentSheet.tsx:129`](../src/features/orders/components/PaymentSheet.tsx:129), [`Sheet.tsx:111`](../src/ui/Sheet.tsx:111), [`ClientForm.tsx:376`](../src/features/clients/components/ClientForm.tsx:376)). Заказчик тестирует на **Android**; `height` корректен, когда **высота контейнера** может меняться — а это как раз наш случай после `flex:1`. Экран в мастере — не header-translucent; `keyboardVerticalOffset` не требуется (навигационные заголовки скрыты — [`_layout.tsx:68`](../src/app/_layout.tsx:68) `headerShown: false`). Если визуальный гейт выявит смещение на Android — допустимо добавить `statusBarTranslucent`/`navigationBarTranslucent` для `Modal` `PaymentSheet` (как в [`Sheet.tsx:106`](../src/ui/Sheet.tsx:106)–107) либо точечно `keyboardVerticalOffset` = `insets.top` (значения inset уже под рукой через `useSafeAreaInsets`, [`OrderWizard.tsx:64`](../src/features/orders/components/OrderWizard.tsx:64)). Базовый вариант — без `keyboardVerticalOffset`.

6. **Архитектура: единый паттерн — «тело с `flex:1` + действие внутри скролла».** Без выносов и обёрток-«соседей». В мастере это значит: футер-surface (`footer`/`footerContent`, [`OrderWizard.tsx:484`](../src/features/orders/components/OrderWizard.tsx:484)–497) **заменяется** строкой «Итого» + кнопкой в конце `ScrollView` (сохранив обработчики `advance`/`save`, `disabled`, `loading` и нижний inset `insets.bottom` как `paddingBottom`). Единственный вынос, который **остаётся** — визуально прижатое поведение («Итого»+«Далее» внизу) сохраняется тем, что контент короткий, а длинный контент прокручивается вместе с кнопкой. Это осознанный компромисс единого паттерна (как в `Sheet`, где футер внутри скролла).

7. **Стиль — на runtime-теме EDIT-8.** Правок палитры нет; `gap`/`padding` — из `theme`. Прямых импортов `palette` не добавляем.

---

## 3. Изменения UI

Ниже — как исполнитель (Сode ui) приводит экраны к единому паттерну.

### 3.1. Мастер «Новый заказ» (шаги 1–3)

Файл — [`OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:272).

- **Тело-ScrollView получает `flex: 1`**: добавить `contentContainerStyle`-совместимый стиль `scroll` = `{ flex: 1 }` и применить к `ScrollView` ([`OrderWizard.tsx:287`](../src/features/orders/components/OrderWizard.tsx:287)); либо `style={styles.scroll}`. `styles.content` (внутренние `padding`/`gap`) сохраняется.
- **Футер мастера ([`OrderWizard.tsx:376`](../src/features/orders/components/OrderWizard.tsx:376)–392) переносится ВНУТРЬ `ScrollView`** (после секций шага — перед `</ScrollView>` на [`OrderWizard.tsx:375`](../src/features/orders/components/OrderWizard.tsx:375)):
  - строка «Итого» (`<AmountRow label="Итого" … >` при `step > 0`) — остаётся ([`OrderWizard.tsx:378`](../src/features/orders/components/OrderWizard.tsx:378));
  - текст «Сохраняем заказ…» — остаётся при `busy` ([`OrderWizard.tsx:379`](../src/features/orders/components/OrderWizard.tsx:379));
  - `Button title={step < 2 ? 'Далее' : 'Сохранить заказ'}` — остаётся с теми же `onPress`/`loading`/`disabled`/`fullWidth` ([`OrderWizard.tsx:384`](../src/features/orders/components/OrderWizard.tsx:384)–390);
  - нижний safe-area inset (`insets.bottom`) добавляется как `paddingBottom` контейнера действия (constraint из `EDIT-24` §3.2, [`OrderWizard.tsx:377`](../src/features/orders/components/OrderWizard.tsx:377)) — т.е. блок действия внутри скролла получает `paddingBottom: spacing.sm + insets.bottom`;
  - разделитель `borderTop` футера (`footer`, [`OrderWizard.tsx:484`](../src/features/orders/components/OrderWizard.tsx:484)) допустимо **убрать** или оставить как верхнюю границу блока действия — решает визуальный гейт.
- **Убрать стили `footer`/`footerContent`** ([`OrderWizard.tsx:484`](../src/features/orders/components/OrderWizard.tsx:484)–497) либо переиспользовать `footerContent` для блока действия внутри скролла (без `surface`-подложки). `Stack.Screen gestureEnabled:false`, `SafeAreaView edges=['top','left','right']` ([`OrderWizard.tsx:282`](../src/features/orders/components/OrderWizard.tsx:282)) — **не менять**.
- `moveTo`/`askExit`/`Keyboard.dismiss()` ([`OrderWizard.tsx:152`](../src/features/orders/components/OrderWizard.tsx:152)–161), `scroll.current?.scrollTo({y:0})` — не менять.
- **Поля количества/единицы** ([`WizardSteps.tsx:211`](../src/features/orders/components/wizard/WizardSteps.tsx:211)–246) — правок в самих полях **не требуется**: доступность обеспечивается общей раскладкой (наблюдение `EDIT-26`).

### 3.2. `PaymentSheet` — пересмотр `EDIT-22`

Файл — [`PaymentSheet.tsx`](../src/features/orders/components/PaymentSheet.tsx:124).

- **ScrollView формы получает `flex: 1`**: применить к [`PaymentSheet.tsx:132`](../src/features/orders/components/PaymentSheet.tsx:132) стиль `style={styles.list}` = `{ flex: 1 }` (или аналогичный) — чтобы внутри `sheet` (`maxHeight:'91%'`) он сжимался и прокручивался до конца.
- Сохранить `KeyboardAvoidingView` + `ScrollView` `keyboardShouldPersistTaps="handled"`/`keyboardDismissMode="on-drag"` ([`PaymentSheet.tsx:127`](../src/features/orders/components/PaymentSheet.tsx:127)–135) и `sheet` `maxHeight:'91%'`/`flexShrink:1` ([`PaymentSheet.tsx:239`](../src/features/orders/components/PaymentSheet.tsx:239)–246) — это задел `EDIT-22`, он **остаётся**.
- **Поле «Заметка»** ([`PaymentSheet.tsx:185`](../src/features/orders/components/PaymentSheet.tsx:185)–194) и **кнопки** ([`PaymentSheet.tsx:202`](../src/features/orders/components/PaymentSheet.tsx:202)–211) должны быть достижимы прокруткой при открытой клавиатуре (критерий приёмки §6).
- При необходимости (визуальный гейт на Android) — добавить `Modal` атрибуты `statusBarTranslucent`/`navigationBarTranslucent` как в [`Sheet.tsx:106`](../src/ui/Sheet.tsx:106)–107, чтобы низ не перекрывался системной панелью. Контракт/логика не меняются.

### 3.3. Другие места, использующие тот же паттерн (проверка, а не переписывание)

Проверено по коду — эти экраны **уже** соответствуют эталону (тело внутри `SafeAreaView(flex:1)`→`KAV(flex:1)`→`ScrollView`, действие внутри скролла), дублирования паттерна нет, переписывать **не нужно**:

- [`ClientForm.tsx:372`](../src/features/clients/components/ClientForm.tsx:372), [`ProductForm.tsx:275`](../src/features/catalog/components/ProductForm.tsx:275), [`RecipeForm.tsx:221`](../src/features/recipes/components/RecipeForm.tsx:221), [`IngredientForm.tsx:143`](../src/features/recipes/components/IngredientForm.tsx:143);
- публичный [`Sheet.tsx:109`](../src/ui/Sheet.tsx:109) (эталон для модальных форм).

**Осознанно НЕ входят** (не используются для ввода с клавиатурой / отдельная задача):

- экран редактирования заказа [`order/[id]/edit.tsx:351`](../src/app/order/[id]/edit.tsx:351) — **нет** `KeyboardAvoidingView` (только `ScrollView`), но это **не** мастер `EDIT-27`; при скролле поле не «уезжает» (нет KAV-компрессии). Верхняя кнопка «Назад» под системной шторкой — уже зарегистрировано в [`EDIT-37`](TASK-UI-REVAMP-3.md:330). Исполнителю предлагается **проверить** это в рамках визуального гейта; при выявлении дефекта — вынести отдельной правкой (не в объём `EDIT-27`).
- экраны без полей ввода — не затрагиваются.

---

## 4. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Регрессия | [`src/features/orders/__tests__/orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:1) | `evaluateOrderDraft`/шаги/валидация **не изменились** (правка — только раскладка) |
| Регрессия | [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts:1) | контракт суммы/превью `PaymentSheet` **не изменился** (валютная логика не тронута) |

Новых **доменных** юнит-тестов не требуется: правка — чистый визуальный слой (раскладка). Новых «чистых» хелперов не вводится (см. §2 — паттерн, а не код-юнит). Поведение при клавиатуре проверяется **визуальным гейтом** (Правило 8) по сценарию:

1. Открыть «Новый заказ» → шаг 1 (клиент) → фокус в полях; шаг 2 (изделия) → **поля «Количество» и «Единица измерения»** — доступны при фокусе (перекрёстно с `EDIT-26`); шаг 3 (детали) → фокус в «Заметка к заказу», адрес, скидка, суммы.
2. В каждом случае: страница не уезжает, вводимое поле видно, «Итого» и «Далее»/«Сохранить заказ» доступны прокруткой.
3. Открыть карточку заказа → «Добавить оплату» → фокус в «Заметка» → поле ввода заметки видно и доступно; кнопки «Сохранить платёж»/«Отмена» достижимы.
4. Android (Expo Go) — целевая платформа заказчика.

---

## 5. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграционные тесты не требуются (схема/миграции не меняются). Порядок: **визуальный гейт** (Правило 8) → команды выше.

---

## 6. Критерии приёмки

- [ ] При фокусе на **любом** поле шагов 1–3 мастер **не уезжает** за край: вводимое поле видно.
- [ ] Строка «Итого» и кнопка «Далее»/«Сохранить заказ» **видны и доступны** при поднятой клавиатуре на всех шагах (≥ 1).
- [ ] Поля **«Количество»** и **«Единица измерения»** позиции доступны при фокусе (перекрёстно с наблюдением `EDIT-26`).
- [ ] В `PaymentSheet` поле **«Заметка»** доступно и **не перекрыто**; кнопки «Сохранить платёж»/«Отмена» достижимы прокруткой.
- [ ] Поле «Сумма, ₽» и превью остатка — по-прежнему видны (сохранён задел `EDIT-22`).
- [ ] Контракт `PaymentSheetProps`, `parsePaymentAmount`, превью и обработчик платежа **не изменились**.
- [ ] Расчёты/валидация/шаги мастера и набор полей **не изменились**; домен/схема/миграции не тронуты.
- [ ] UI на runtime-теме EDIT-8; публичный [`Sheet`](../src/ui/Sheet.tsx:54) не переписан.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; регрессии `orderWizard.test.ts` и `orderCard.test.ts` зелёные.
- [ ] Ручной прогон Android (Expo Go): сценарий §4 (мастер шаги 1–3 + `PaymentSheet`-заметка).

---

## 7. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- **`EDIT-22` ([`plans/EDIT-22-PAYMENT-KEYBOARD.md`](EDIT-22-PAYMENT-KEYBOARD.md:1)) — ПЕРЕСМОТР.** Его решение (обернуть содержимое `PaymentSheet` в `KeyboardAvoidingView`+`ScrollView`, `sheet` с `maxHeight:'91%'`/`flexShrink:1`) **сохраняется**, но признаётся **недостаточным**: `ScrollView` без `flex:1` внутри ограниченного `sheet` не доводит прокрутку до конца — поле «Заметка» (низ формы) остаётся перекрытым. Верх (поле «Сумма») починено верно. Отметка `EDIT-22` в реестре ([`UI-REVAMP.md`](UI-REVAMP.md:49)) не удаляется; пересмотр оформлен ссылкой на **настоящую спецификацию** `EDIT-27`. Заголовок интерфейсного комментария [`PaymentSheet.tsx:40`](../src/features/orders/components/PaymentSheet.tsx:40) дополняется пометкой `EDIT-27`.
- **`EDIT-24` ([`plans/EDIT-24-BOTTOM-SAFE-AREA.md`](EDIT-24-BOTTOM-SAFE-AREA.md:1)) — уточнение, не переоткрытие.** Решение «прижать футер мастера к низу (`paddingBottom: spacing.sm + insets.bottom`)» ([`OrderWizard.tsx:377`](../src/features/orders/components/OrderWizard.tsx:377)) **меняется способом**: нижний inset сохраняется, но блок действия переносится **внутрь** `ScrollView` (единый паттерн, решение §2.4). Прецедент сохранности: `EDIT-19` → `EDIT-24` «эталон не изменён». Отметки `EDIT-24` в реестре не удаляются; ссылка — на `EDIT-27`.
- **`EDIT-21` ([`plans/EDIT-21-ORDER-WIZARD.md`](EDIT-21-ORDER-WIZARD.md:1)) не переоткрывается.** Удалённый дубль «Предварительная сумма», стиль «Назад» и акцентная подсказка о выходном — сохраняются; меняется только расположение блока «Итого»+кнопки (перенос в скролл).
- **`EDIT-26` ([`plans/EDIT-26-COST-UNITS.md`](EDIT-26-COST-UNITS.md:1)) — перекрёстная ссылка.** Наблюдение фазы Сode ui `EDIT-26` (недоступность полей единицы/количества) относится к **этому** дефекту раскладки; `EDIT-26` не переоткрывается — его доменные решения (единица первична, `unitCostForUnit()`, инвалидация `costs`) не затрагиваются.

---

## 8. Открытый вопрос §7 трекера — ответ

**Вопрос ([`plans/TASK-UI-REVAMP-3.md`](TASK-UI-REVAMP-3.md:365)):** «Где именно первопричина регрессии и какие ещё места затронуты».

**Ответ.**

- **Первопричина (общий класс — раскладка при клавиатуре; не связано с `EDIT-22`):**
  1. **Мастер `OrderWizard`:** кнопка действия вынесена в **фиксированный футер-сосед** ([`OrderWizard.tsx:376`](../src/features/orders/components/OrderWizard.tsx:376)) при теле-ScrollView **без `flex:1`** ([`OrderWizard.tsx:287`](../src/features/orders/components/OrderWizard.tsx:287)) → `KeyboardAvoidingView` с `behavior="height"` ([`OrderWizard.tsx:285`](../src/features/orders/components/OrderWizard.tsx:285)) не может сжать тело с контентом на всю высоту, поэтому футер уходит за край. Мастер — **единственный** экран, отступивший от эталона «действие внутри скролла» (Client/Product/Recipe/Ingredient/`Sheet`).
  2. **`PaymentSheet`:** `ScrollView` ([`PaymentSheet.tsx:132`](../src/features/orders/components/PaymentSheet.tsx:132)) **без `flex:1`** внутри `sheet` с фиксированным `maxHeight:'91%'` ([`PaymentSheet.tsx:239`](../src/features/orders/components/PaymentSheet.tsx:239)) → прокрутка не доходит до конца, низ (поле «Заметка») перекрыт. Это **недостаточность** правки `EDIT-22`, а не её регресс.
- **Проверка: `EDIT-22` не мог регрессировать мастер** — он менял только [`PaymentSheet.tsx`](../src/features/orders/components/PaymentSheet.tsx:1), который используется лишь в [`order/[id].tsx:407`](../src/app/order/[id].tsx:407); мастер его не подключает.
- **Какие ещё места затронуты:**
  - **Мастер, шаги 1–3:** все поля — шаг 1 [`WizardClientStep`](../src/features/orders/components/wizard/WizardCatalog.tsx:1) (`DraftField`), шаг 2 [`WizardSteps.tsx:211`](../src/features/orders/components/wizard/WizardSteps.tsx:211)–246 (`qty`, `unit`, `unitPrice`, `unitCost`) и шаг 3 [`WizardSteps.tsx:334`](../src/features/orders/components/wizard/WizardSteps.tsx:334)–533 (адрес, окно доставки, скидка, `note`, повод, первые платёж-поля). Отдельных правок полей не требуется — лечится общей раскладкой.
  - **`PaymentSheet`:** поле «Заметка» ([`PaymentSheet.tsx:185`](../src/features/orders/components/PaymentSheet.tsx:185)) и кнопки ([`PaymentSheet.tsx:202`](../src/features/orders/components/PaymentSheet.tsx:202)); поле «Сумма» уже исправлено `EDIT-22`.
  - **`EDIT-26` (перекрёстно):** недоступность полей единицы/количества в форме заказа — тот же дефект мастера.
  - **Не затронуты (уже соответствуют эталону):** `ClientForm`, `ProductForm`, `RecipeForm`, `IngredientForm`, публичный `Sheet`.
  - **Пограничный экран (вне объёма, на проверку):** [`order/[id]/edit.tsx:351`](../src/app/order/[id]/edit.tsx:351) — нет `KeyboardAvoidingView`; при выявлении дефекта в гейте — отдельная правка.

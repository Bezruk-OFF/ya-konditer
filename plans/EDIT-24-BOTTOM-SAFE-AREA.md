# Правка №19. Нижняя safe-area экранов

> Спецификация правки №19 реестра [UI-REVAMP](UI-REVAMP.md:34) (строка пакета №19, `EDIT-24`). Устраняет перекрытие нижних кнопок/FAB системной навигационной шторкой Android на затронутых экранах. **Независимая** правка, **цикл Сode ui** (визуальный слой). Ниже — границы, единый подход (§2) и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код (эталон): [`src/app/order/[id].tsx:296`](../src/app/order/[id].tsx:296) (`edges={['top','left','right','bottom']}` — образец после EDIT-19), [`src/app/(tabs)/orders.tsx:317`](../src/app/(tabs)/orders.tsx:317) (FAB «Новый заказ`), [`src/app/catalog/index.tsx:305`](../src/app/catalog/index.tsx:305) (FAB «Добавить изделие»), [`src/app/ingredients/index.tsx:270`](../src/app/ingredients/index.tsx:270) (FAB «Добавить ингредиент»), [`src/app/(tabs)/clients.tsx:188`](../src/app/(tabs)/clients.tsx:188) (FAB «Новый клиент»), [`src/app/order/[id]/edit.tsx:344`](../src/app/order/[id]/edit.tsx:344) («Сохранить заказ»), [`src/features/clients/components/ClientForm.tsx:604`](../src/features/clients/components/ClientForm.tsx:604) («Сохранить клиента/изменения»), [`src/features/clients/components/ClientCard.tsx:170`](../src/features/clients/components/ClientCard.tsx:170) («Убрать клиента в архив»), [`src/features/catalog/components/ProductForm.tsx:418`](../src/features/catalog/components/ProductForm.tsx:418) («Добавить в каталог/Сохранить»), [`src/features/recipes/components/IngredientForm.tsx:310`](../src/features/recipes/components/IngredientForm.tsx:310) («Добавить в справочник»), [`src/features/recipes/components/RecipeForm.tsx:424`](../src/features/recipes/components/RecipeForm.tsx:424) («Сохранить рецепт/изменения»), [`src/features/orders/components/OrderWizard.tsx:367`](../src/features/orders/components/OrderWizard.tsx:367) (футер мастера), [`src/ui/theme.ts:85`](../src/ui/theme.ts:85) (`spacing`), [`src/app/(tabs)/_layout.tsx:52`](../src/app/(tabs)/_layout.tsx:52) (`tabBarStyle`).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить кнопки/FAB на телефоне с системной шторкой Android; только после подтверждения выполняются проверки (§5).

> **Происхождение (не переоткрытие).** Правка возникла как **отложенный пункт визуального гейта [EDIT-18](EDIT-18-NAV-HEADERS.md:1)**: при приёмке шапок заказчик отметил, что нижние кнопки/FAB перекрываются системной шторкой Android. Это **новый цикл**, а не переоткрытие завершённых `EDIT-18`/`EDIT-19`.

> **Не переоткрывает завершённые циклы.** В [`src/app/order/[id].tsx`](../src/app/order/[id].tsx:296) нижний отступ уже добавлен точечно в [EDIT-19](EDIT-19-ORDER-CARD.md:1) (`edges` включает `'bottom'`) — это **эталон**, а не объект правки: единый подход (§2) доводит остальные экраны до того же состояния, не дублируя приём и не откатывая EDIT-19.

---

## 1. Границы и цель

**Сквозной сценарий.** Ни одна нижняя кнопка/FAB не перекрывается системной навигационной шторкой Android: кондитер видит и нажимает «Новый заказ», «Добавить изделие/ингредиент/клиента», «Сохранить заказ/изменения/клиента», «Убрать клиента в архив» целиком.

**Текущее состояние (проверено по коду):**

- Часть экранов задаёт **полный** набор краёв, включая `bottom` — [`order/[id].tsx:296`](../src/app/order/[id].tsx:296) (после EDIT-19); это корректный эталон;
- Большинство экранов задаёт только `edges={['top','left','right']}` — например [`orders.tsx:235`](../src/app/(tabs)/orders.tsx:235), [`catalog/index.tsx:158`](../src/app/catalog/index.tsx:158), [`ingredients/index.tsx:141`](../src/app/ingredients/index.tsx:141), [`clients.tsx:105`](../src/app/(tabs)/clients.tsx:105), [`client/[id].tsx:132`](../src/app/client/[id].tsx:132), [`calendar.tsx:107`](../src/app/(tabs)/calendar.tsx:107), [`finance.tsx:179`](../src/app/(tabs)/finance.tsx:179), [`profile.tsx:193`](../src/app/profile.tsx:193), [`order/[id]/edit.tsx:363`](../src/app/order/[id]/edit.tsx:363) и др.;
- FAB-кнопки — абсолютно позиционированы с `bottom: spacing.lg` ([`orders.tsx:535`](../src/app/(tabs)/orders.tsx:535), [`catalog/index.tsx:474`](../src/app/catalog/index.tsx:474), [`ingredients/index.tsx:388`](../src/app/ingredients/index.tsx:388), [`clients.tsx:238`](../src/app/(tabs)/clients.tsx:238)) — без учёта нижнего inset;
- Во всём `src/` **не используется** [`useSafeAreaInsets`](https://docs.expo.dev/versions/latest/sdk/safe-area-context/) — единый приём пока не выбран.

**Объём правки (in scope):**

- выбор **единого подхода** к нижней safe-area (§2);
- доведение краёв/inset до эталона на затронутых экранах (§3);
- формы сохранения и FAB — с учётом нижнего inset (§3.2, §3.3).

**Вне объёма (out of scope):**

- доменная логика, схема, миграции — **не входят**;
- верхняя/боковые safe-area, навигаторы/маршруты — **не входят**;
- стиль/порядок блоков карточек ([EDIT-19](EDIT-19-ORDER-CARD.md:1)), шапки ([EDIT-18](EDIT-18-NAV-HEADERS.md:1)) — **не переоткрываются**;
- публичный [`src/ui/Sheet.tsx`](../src/ui/Sheet.tsx:121) уже использует `edges={['left','right','bottom']}` — **не трогается**.

---

## 2. Решение: единый подход к нижней safe-area

**Требование:** нижние кнопки/FAB не должны перекрываться системной шторкой Android; приём должен быть единым (не дублироваться) и учитывать эталон EDIT-19.

| Вариант | Как | Оценка |
|---|---|---|
| **1. `edges` с `'bottom'`** на каждом затронутом [`SafeAreaView`](https://docs.expo.dev/versions/latest/sdk/safe-area-context/) | Добавить `'bottom'` в `edges` экрана (как уже сделано в [`order/[id].tsx:296`](../src/app/order/[id].tsx:296)) | Просто, консистентно с самим паттерном проекта; НЕ даёт inset как число для **absolute**-FAB (SafeAreaView создаёт padding-контейнер, а FAB позиционируется от низа окна) |
| **2. `useSafeAreaInsets()`** | Взять `insets.bottom`, прибавить к `bottom` FAB и к нижнему `padding` футеров форм | Даёт точное число; требует правки стилей (фабрика темы), но снимает перекрытие у absolute-элементов и у «прижатых» футеров |
| **3. Комбинация** | `edges` с `'bottom'` для экранов со **скроллом** (кнопка в потоке), `useSafeAreaInsets().bottom` — там, где элемент **absolute** (FAB) | Единый приём с двумя ветками по характеру элемента; минимально и предсказуемо |

**Решение: вариант 3 (комбинация), как единый приём проекта.**

- **3.1. Экран со скроллом, нижняя кнопка в потоке** (карточки, формы-`ScrollView`, мастер): к [`SafeAreaView`](https://docs.expo.dev/versions/latest/sdk/safe-area-context/) экрана добавить `'bottom'` в `edges` (эталон — [`order/[id].tsx:296`](../src/app/order/[id].tsx:296)). Нижний отступ CTA достаётся автоматически; дублировать ручным `paddingBottom` не нужно.
- **3.2. Футер формы, прижатый к низу** (`KeyboardAvoidingView` + `ScrollView` + футер): добавить `'bottom'` в `edges` экрана; если футер всё же упирается, нижний `padding` футера вычислять как `spacing.lg + insets.bottom` через [`useSafeAreaInsets`](https://docs.expo.dev/versions/latest/sdk/safe-area-context/).
- **3.3. Абсолютный FAB** (позиция от низа **окна**): к `bottom` прибавить `insets.bottom` — `bottom: spacing.lg + insets.bottom`; `edges` экрана при этом оставить как есть (контейнер списка уже не занимает низ под FAB). Это единственное место, где `edges` недостаточно, потому что FAB позиционируется в координатах окна, а не содержимого.

**Обоснование единого приёма.** Проект уже использует «края» [`SafeAreaView`](https://docs.expo.dev/versions/latest/sdk/safe-area-context/) как основной инструмент; там, где этого достаточно (элемент в потоке), `edges` — минимальная и консистентная правка. `useSafeAreaInsets()` вводится **точечно** только для absolute-FAB и прижатого футера — чтобы не менять приём на всех экранах и не плодить `paddingBottom`-константы. Оба инструмента из одного пакета `react-native-safe-area-context` (уже подключён, `Tabs` учитывает нижний inset таб-бара, [`_layout.tsx:52`](../src/app/(tabs)/_layout.tsx:52)).

**Открытая точка решения (§8 п. 1).** Порядок применения: сначала чинить экраны со **скроллом/футером** (§3.1–3.2), затем FAB (§3.3); либо наоборот. Рекомендация — по убыванию частоты экрана (сначала «Заказы», «Каталог», «Клиенты», «Ингредиенты»).

---

## 3. Изменения UI

### 3.1. Экраны со скроллом — добавить `'bottom'` в `edges`

- [`src/app/catalog/index.tsx:158`](../src/app/catalog/index.tsx:158) — «Каталог» (`edges={['top','left','right']}` → добавить `'bottom'`; есть absolute-FAB, см. §3.3 для FAB).
- [`src/app/(tabs)/orders.tsx:235`](../src/app/(tabs)/orders.tsx:235) — «Заказы».
- [`src/app/(tabs)/clients.tsx:105`](../src/app/(tabs)/clients.tsx:105) — «Клиенты».
- [`src/app/ingredients/index.tsx:141`](../src/app/ingredients/index.tsx:141) — «Ингредиенты».
- [`src/app/client/[id].tsx:132`](../src/app/client/[id].tsx:132) — карточка клиента (нижняя кнопка «Убрать клиента в архив», [`ClientCard.tsx:170`](../src/features/clients/components/ClientCard.tsx:170)).
- [`src/app/(tabs)/calendar.tsx:107`](../src/app/(tabs)/calendar.tsx:107) — «Календарь» (CTA «Новый заказ» в футере списка дня, [`calendar.tsx:430`](../src/app/(tabs)/calendar.tsx:430)).
- [`src/app/(tabs)/finance.tsx:179`](../src/app/(tabs)/finance.tsx:179) и [`src/app/profile.tsx:193`](../src/app/profile.tsx:193) — проверить и добавить `'bottom'` для консистентности.
- Экран «Сегодня» ([`index.tsx:216`](../src/app/(tabs)/index.tsx:216), `edges={['top']}`) — CTA «Новый заказ» в конце прокрутки ([`index.tsx:323`](../src/app/(tabs)/index.tsx:323)); добавить `'left','right','bottom'` (CTA не должен упираться в шторку).
- [`src/app/calendar-settings.tsx:137`](../src/app/calendar-settings.tsx:137), [`src/app/preset-registries.tsx:252`](../src/app/preset-registries.tsx:252), [`src/app/catalog/categories.tsx:211`](../src/app/catalog/categories.tsx:211) — нижняя часть списков/листов; добавить `'bottom'`.

### 3.2. Формы и футеры сохранения

- [`src/app/order/[id]/edit.tsx:363`](../src/app/order/[id]/edit.tsx:363) — футер «Сохранить заказ» ([`edit.tsx:343`](../src/app/order/[id]/edit.tsx:343)); добавить `'bottom'` в `edges` ([`edit.tsx:363`](../src/app/order/[id]/edit.tsx:363)).
- [`src/features/clients/components/ClientForm.tsx:372`](../src/features/clients/components/ClientForm.tsx:372) — футер «Сохранить клиента/изменения» ([`ClientForm.tsx:604`](../src/features/clients/components/ClientForm.tsx:604)); добавить `'bottom'`.
- [`src/features/catalog/components/ProductForm.tsx:268`](../src/features/catalog/components/ProductForm.tsx:268) — «Добавить в каталог/Сохранить» ([`ProductForm.tsx:418`](../src/features/catalog/components/ProductForm.tsx:418)); добавить `'bottom'`.
- [`src/features/recipes/components/IngredientForm.tsx:142`](../src/features/recipes/components/IngredientForm.tsx:142) — «Добавить в справочник/Сохранить» ([`IngredientForm.tsx:310`](../src/features/recipes/components/IngredientForm.tsx:310)); добавить `'bottom'`.
- [`src/features/recipes/components/RecipeForm.tsx:221`](../src/features/recipes/components/RecipeForm.tsx:221) — «Сохранить рецепт/изменения» ([`RecipeForm.tsx:424`](../src/features/recipes/components/RecipeForm.tsx:424)); добавить `'bottom'`.
- [`src/features/orders/components/OrderWizard.tsx:273`](../src/features/orders/components/OrderWizard.tsx:273) — футер мастера «Далее/Сохранить заказ» ([`OrderWizard.tsx:367`](../src/features/orders/components/OrderWizard.tsx:367)); `SafeAreaView` без `edges` — задать `edges={['top','left','right','bottom']}` либо прибавить `insets.bottom` к нижнему `padding` футера ([`OrderWizard.tsx:475`](../src/features/orders/components/OrderWizard.tsx:475)).

### 3.3. Абсолютные FAB — прибавка `insets.bottom`

- [`src/app/(tabs)/orders.tsx:535`](../src/app/(tabs)/orders.tsx:535) — FAB «Новый заказ» (`bottom: spacing.lg` → `spacing.lg + insets.bottom`).
- [`src/app/catalog/index.tsx:474`](../src/app/catalog/index.tsx:474) — FAB «Добавить изделие».
- [`src/app/ingredients/index.tsx:388`](../src/app/ingredients/index.tsx:388) — FAB «Добавить ингредиент».
- [`src/app/(tabs)/clients.tsx:238`](../src/app/(tabs)/clients.tsx:238) — FAB «Новый клиент».
- Реализация: `const insets = useSafeAreaInsets();` в компоненте экрана, стиль FAB — из фабрики темы, `bottom` считается на месте (`{ ...styles.fab, bottom: spacing.lg + insets.bottom }`) либо фабрика принимает `insetsBottom` — на усмотрение исполнителя; ключевое — единый приём и runtime-тема EDIT-8.

### 3.4. Совместимость с EDIT-8 и EDIT-19

- Только runtime-тема: стили — фабрика от `ThemeValue` ([`useThemedStyles`](../src/ui/useThemedStyles.ts:1)); новых цветов не вводится. `useSafeAreaInsets` — хук, значения не зависят от темы.
- [`src/app/order/[id].tsx:296`](../src/app/order/[id].tsx:296) **не правится** — он эталон; единый приём лишь приводит прочие экраны к его виду.

---

## 4. Список тестов

Отдельных юнит-тестов нет (разметка/отступы) — проверка визуальным гейтом (Правило 8). Регрессия — общий прогон `npm test` (логика/схема не меняются).

---

## 5. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграционные тесты не требуются. Порядок: **визуальный гейт** (Правило 8) → команды выше.

---

## 6. Критерии приёмки

- [ ] Ни одна нижняя кнопка/FAB не перекрывается системной шторкой Android: «Новый заказ», «Добавить изделие/ингредиент/клиента», «Сохранить заказ/изменения/клиента», «Убрать клиента в архив» видны и нажимаемы целиком.
- [ ] Применён **единый подход** (§2): `edges` с `'bottom'` для элементов в потоке; `useSafeAreaInsets().bottom` — только для absolute-FAB и прижатого футера.
- [ ] [`src/app/order/[id].tsx`](../src/app/order/[id].tsx:296) (эталон EDIT-19) не изменён; дублирования приёма нет.
- [ ] UI на runtime-теме EDIT-8; домен/схема/миграции/навигаторы не менялись; [`src/ui/Sheet.tsx`](../src/ui/Sheet.tsx:121) не тронут.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты `EDIT-6`…`EDIT-22` зелёные.
- [ ] Ручной прогон Android (Expo Go) с жестовой навигацией: кнопки/FAB выше системной полосы.

---

## 7. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Точечный нижний отступ карточки заказа ([`order/[id].tsx:296`](../src/app/order/[id].tsx:296), EDIT-19) **не отменяется** — становится эталоном единого подхода. Ссылка — на настоящую спецификацию (EDIT-24).
- Правки шапок ([EDIT-18](EDIT-18-NAV-HEADERS.md:1)), карточки ([EDIT-19](EDIT-19-ORDER-CARD.md:1)) и фильтров ([EDIT-17](EDIT-17-ORDERS-FILTERS.md:1)) **не переоткрываются**.

---

## 8. Открытые точки решения

1. **Порядок применения** (§2): сначала экраны со скроллом/футером (§3.1–3.2) или сначала FAB (§3.3). Рекомендация — по частоте экрана: «Заказы» → «Каталог» → «Клиенты» → «Ингредиенты» → формы → мастер.
2. **Футер мастера** ([`OrderWizard.tsx:367`](../src/features/orders/components/OrderWizard.tsx:367)): добавить `'bottom'` в `edges` либо прибавить `insets.bottom` к `padding` футера — решается на месте по результату визуального гейта.

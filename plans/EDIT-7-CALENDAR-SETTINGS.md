# Правка №2. Экран «Настройки календаря», свайпы и выходные дни

> Спецификация правки №2 пакета UI-REVAMP. Реестр правок — [plans/UI-REVAMP.md](plans/UI-REVAMP.md) (пункт №2, файл EDIT-7). Затрагивает экран календаря [`calendar.tsx`](src/app/(tabs)/calendar.tsx:78), презентационную сетку [`CalendarMonth.tsx`](src/features/orders/components/CalendarMonth.tsx:65), личный кабинет [`profile.tsx`](src/app/profile.tsx:118), корневой стек [`_layout.tsx`](src/app/_layout.tsx:47), схему [`schema.ts`](src/data/schema.ts:1) и мастер заказа [`OrderWizard.tsx`](src/features/orders/components/OrderWizard.tsx:50). Ниже — контракты, решения, развилки и приёмка, **не реализация**.

> Связанные спецификации: [EDIT-1 «Редактирование заказа»](plans/EDIT-1-ORDER-EDIT.md) (формат и конвенции этого документа), [EDIT-6 «Точность себестоимости»](plans/EDIT-6-COST-PRECISION.md) (завершён, не переоткрывается).

> **Статус: спецификация готова (РЕВИЗИЯ 2).** Дата: 2026-12-23. Ожидает ревью заказчика. Реализация — режим Code ui (визуальный слой и навигация) и режим Code (данные и миграция). Открытые развилки — §2.1 решение №14 и §8 (легенда, вариант 1/2): выбор делается **по показу на телефоне в Expo Go**, а не заранее.

> **Пометка о пересмотре (РЕВИЗИЯ 2).** Первая редакция §3 (жесты) не прошла приёмку на устройстве: горизонтальный свайп работал, вертикальный (collapse/expand) — нет. Диагностика подтвердила три причины: (Р1) сетка внутри вертикального `FlashList`, и нативный скролл на Android гасит жесты RNGH, забрав поток касаний; (Р2) `.blocksExternalGesture(<ref FlashList>)` не работает — у `FlashListRef` нет `handlerTag`, relation молча отбрасывается; (Р3) `Gesture.Race` + `failOffsetX([-16,16])` при `activeOffsetY([-24,24])` давали «мёртвую зону» 16–20 pt, где гас ни один жест. §2 п. 3 и §3 переписаны на `Gesture.Exclusive` + согласованные пороги + привязку к нативному скроллу через `Gesture.Native()`. Раздел §3.3 и критерии §11 обновлены соответственно. Разделы данных (§6) не пересматриваются — дата-слой реализован и не переоткрывается.

> **Пометка о пересмотре (РЕВИЗИЯ 3).** Развитие развилки **R1** (§8, где живёт легенда загрузки) по результату показа в Expo Go. Заказчик решил: **оба варианта остаются** (компонент поддерживает и «в настройках», и «компактно на экране»), но содержание и размещение легенды доработаны: (A) в легенде убран значок (кружок) для «нет заказов» и слова «Нет заказов» — остаются только три подсказки **«Есть место», «Плотно», «Перегруз»**; пустой день в сетке показывает **ровно один `0` без маркера** (сейчас кружок рядом с нулём дублирует ноль); за счёт этого легенда в календаре — **одна строка**. (B) Блок легенды (`LoadLegendSection`) перенесён **внутрь блока «Дневной лимит»**, присоединён **внизу** (после переключателя «Показывать лимит в календаре»), и **скрыт при выключенном лимите** (`daily_order_limit_enabled`), **видим при включённом**. Правка — **только визуальный слой**; домен [`CALENDAR_LOAD_LABELS`](src/features/orders/calendar.ts:18) и расчёт загрузки не меняются (категория `empty` нужна заголовку дня [`calendar.tsx:362`](src/app/(tabs)/calendar.tsx:362) и a11y [`CalendarMonth.tsx:238`](src/features/orders/components/CalendarMonth.tsx:238)). Новый документ пересмотра — **[plans/EDIT-7-R1-LEGEND.md](plans/EDIT-7-R1-LEGEND.md)** (требования A1–A3, B4–B5; критерии приёмки). Существующие пункты EDIT-7 не удаляются — остаются историческим следом.

---

## 1. Границы и цель (in/out of scope)

**Сквозной сценарий.** Кондитер открывает вкладку «Календарь», переключает вид «месяц ↔ неделя» свайпом по сетке вверх/вниз (без кнопок под сеткой), открывает из шапки новый экран «Настройки календаря» и там управляет дневным лимитом, переключателем значимых дат и списком выходных дней; выходные дни подсвечиваются в сетке, а мастер заказа предупреждает при попытке назначить заказ на выходной.

**Объём правки (in scope):**

- **A.** Удаление кнопок «Развернуть неделю» [`CalendarMonth.tsx:294`](src/features/orders/components/CalendarMonth.tsx:294) и «К месяцу» [`CalendarMonth.tsx:303`](src/features/orders/components/CalendarMonth.tsx:303); переключение вида вертикальным свайпом по сетке (`вверх → expandWeek()`, `вниз → collapseToMonth()`).
- **B.** Кнопка-иконка настроек в шапке календаря на уровне заголовка «Календарь» [`calendar.tsx:226`](src/app/(tabs)/calendar.tsx:226) + новый маршрут `calendar-settings` и его регистрация.
- **C.** Перенос блока дневного лимита из [`SettingsSection`](src/app/profile.tsx:194) в новый экран; перенос переключателя значимых дат [`calendar.tsx:246`](src/app/(tabs)/calendar.tsx:246) в новый экран; перенос подсказок о лимите [`calendar.tsx:305`](src/app/(tabs)/calendar.tsx:305) в новый экран. Слой подсветки значимых дат в календаре сохраняется, добавляется превью-пример.
- **D.** Новый блок «Выходные дни»: модель данных (таблица `calendar_holidays`) + миграция `0010`; репозиторий; подсветка выходных в сетке; предупреждение (не запрет) в `OrderWizard`.
- **E.** Фиксация развилки «легенда загрузки» двух вариантов (§8) с точкой решения.

**Вне объёма (out of scope):**

- **доменная логика заказов не меняется**: `evaluateOrderDraft`, `createOrderSchema`, расчёт загрузки [`calculateCalendarDayLoad()`](src/features/orders/calendar.ts:52) и [`groupCalendarOrders()`](src/features/orders/calendar.ts:205) не трогаются; в `OrderWizard` добавляется **только предупреждение**, без блокировки сохранения;
- **выходной день — не день недели**: повторяющихся «каждую субботу» правил нет, только конкретные даты (решение №4 §2);
- **стрелки ‹ › и диапазон недели оставляем** [`CalendarMonth.tsx:270`](src/features/orders/components/CalendarMonth.tsx:270);
- **БД трогается лишь для выходных дней**: настройки остаются в таблице `settings` «ключ — значение» [`schema.ts:705`](src/data/schema.ts:705), новых ключей настроек для лимита/значимых дат не заводится;
- **легенда загрузки не удаляется и не переносится молча** — она остаётся развилкой (§8), оба варианта допустимы;
- правки иных экранов (каталог, клиенты, финансы) и других спецификаций пакета (EDIT-8…EDIT-13) не затрагиваются.

**Завершённый цикл EDIT-6 не переоткрывается**: его решения и миграция `0009` остаются историческим следом [plans/EDIT-6-COST-PRECISION.md](plans/EDIT-6-COST-PRECISION.md).

---

## 2. Ключевые решения и обоснования

1. **Переключение вида — вертикальный свайп по сетке, не по списку заказов.** Кнопки под сеткой [`CalendarMonth.tsx:294`](src/features/orders/components/CalendarMonth.tsx:294) и [`CalendarMonth.tsx:303`](src/features/orders/components/CalendarMonth.tsx:303) удаляются; вместо них новый вертикальный жест в компоненте сетки. Жест живёт **на сетке** (`GestureDetector` вокруг ячеек [`CalendarMonth.tsx:247`](src/features/orders/components/CalendarMonth.tsx:247)), а не на строке заказа: так область активации отделена от списка.

2. **КРИТИЧНЫЙ РИСК: сетка внутри вертикального `FlashList`.** Список заказов — вертикальный [`FlashList`](src/app/(tabs)/calendar.tsx:216), а сетка календаря лежит в его `ListHeaderComponent` [`calendar.tsx:224`](src/app/(tabs)/calendar.tsx:224). Значит, вертикальный палец на сетке по умолчанию прокручивает список. Существующий горизонтальный жест сейчас гасит вертикальные паны через `failOffsetY([-20, 20])` [`CalendarMonth.tsx:111`](src/features/orders/components/CalendarMonth.tsx:111) — именно поэтому прокрутка списка сегодня не ломается. Схема разграничения §3 сохраняет это свойство: **свайп активируется только когда список находится в самом верху, только при уверенном вертикальном движении и блокирует внешний скролл на время активации**.

3. **Порядок жестов: `Exclusive` с приоритетом вертикали (пересмотрено в РЕВИЗИИ 2).** Горизонтальный свайп (месяц ↔ неделя по горизонтали) сохраняется без изменений [`CalendarMonth.tsx:98`](src/features/orders/components/CalendarMonth.tsx:98); вертикальный добавляется рядом. Вместо первоначального `Gesture.Race(...)` используется `Gesture.Exclusive(verticalPanGesture, panGesture)`: вертикаль получает приоритет и активируется раньше горизонтали. `Race` отвергнут, потому что при нём оба жеста стартуют одновременно и `failOffsetX` гасит вертикальный диагональный свайп до достижения `activeOffsetY` (находка Р3). Пороги отказа/активации согласованы (см. §3.2), чтобы диагональное движение пальцем не проваливалось в «мёртвую зону».

4. **Выходной день — конкретная дата, а не день недели.** Как решено заказчиком: «выходной — это 1 января, а не „каждая суббота“». Модель — таблица `calendar_holidays` с полем даты `YYYY-MM-DD` и **уникальным индексом** по дате (ключ нормализации — сама каноническая дата формата `DateOnly`). Отдельного поля «день недели» нет.

5. **Выходной — подсказка, а не запрет.** Подсветка в сетке и предупреждение в мастере; сохранение заказа на выходной **не блокируется**. Доменная оценка черновика не меняется (§1).

6. **Настройки календаря — отдельный экран, не таб.** Шестая вкладка не добавляется: таб-бар остаётся из пяти разделов [`_layout.tsx:50`](src/app/(tabs)/_layout.tsx:50). Маршрут `calendar-settings` — сосед вкладок в корневом стеке, по образцу `/profile` [`_layout.tsx:80`](src/app/_layout.tsx:80).

7. **Регистрация маршрута — в корневом стеке, а не в табах.** Файл `src/app/calendar-settings.tsx` регистрируется `<Stack.Screen name="calendar-settings" />` в **корневом** [`src/app/_layout.tsx`](src/app/_layout.tsx:52) (тем же способом, что `profile`). Layout вкладок [`src/app/(tabs)/_layout.tsx`](src/app/(tabs)/_layout.tsx:34) описывает только табы и для этого маршрута не подходит.

8. **Перенос блоков без второго источника правды.** Блок дневного лимита — целиком карточка [`profile.tsx:283`](src/app/profile.tsx:283) с полем, кнопкой и переключателем — переносится в новый экран; из [`SettingsSection`](src/app/profile.tsx:194) удаляется, а вызов [`profile.tsx:162`](src/app/profile.tsx:162) убирается. Запись остаётся через тот же [`api.setSetting`](src/features/orders/store.ts:556) и тот же реестр настроек [`settings.ts:196`](src/data/settings.ts:196) — новых ключей нет.

9. **Переключатель значимых дат переезжает, слой подсветки остаётся.** Блок значимых дат [`calendar.tsx:246`](src/app/(tabs)/calendar.tsx:246) (карточка со `Switch`) удаляется с экрана календаря; логика чтения и подсветки (`useCalendarSignificantDates`, `projectSignificantDatesToRange`, маркер [`CalendarMonth.tsx:427`](src/features/orders/components/CalendarMonth.tsx:427)) сохраняется полностью. Ключ настройки `calendar_significant_dates_enabled` [`settings.ts:210`](src/data/settings.ts:210) не меняется.

10. **Подсказки о лимите переезжают, а не удаляются.** Текстовый блок про дневной лимит на экране календаря [`calendar.tsx:305`](src/app/(tabs)/calendar.tsx:305) (строки [`calendar.tsx:317`](src/app/(tabs)/calendar.tsx:317), [`calendar.tsx:326`](src/app/(tabs)/calendar.tsx:326)) размещается на экране настроек календаря. **Объём «подсказок о лимите»** включает и цветовую легенду под сеткой [`CalendarMonth.tsx:354`](src/features/orders/components/CalendarMonth.tsx:354) — это развилка §8.

11. **Превью-пример значимых дат — в настройках.** На новом экране рядом с переключателем показывается статичный превью-пример: ячейка дня с маркером значимой даты (тот же токен [`palette.significantDate`](src/ui/theme.ts:43) и форма маркера [`CalendarMonth.tsx:427`](src/features/orders/components/CalendarMonth.tsx:427)). Превью — презентационное, данные не читаются: кондитер видит, что включает.

12. **Новый цветовой токен для выходных.** В [`palette`](src/ui/theme.ts:12) добавляются `holiday` и `holidaySoft`, отличные и от мягких цветов загрузки, и от прохладного `significantDate`: выходной должен читаться как «нерабочий день», не как «праздник клиента» и не как «нет заказов».

13. **Чтение выходных — по месяцу видимой сетки.** Диапазон чтения выходных повторяет диапазон проекции значимых дат (границы сетки) [`calendar.tsx:162`](src/app/(tabs)/calendar.tsx:162); это позволяет одним запросом подсветить и соседние дни. Подсветка — `ReadonlySet<DateOnly>`, как `significantDays`.

14. **Развилка R1 — где живёт легенда загрузки (вариант 1 / вариант 2).** Оба варианта описаны в §8; обязательным ни один не считается до показа на телефоне. Точка решения: **после ручного прогона в Expo Go по критерию сравнения §8.3**. Реализация обязана оставить структуру такой, чтобы переход между вариантами не требовал переделки данных и навигации.

---

## 3. Контракты: разграничение жестов (сетка внутри FlashList)

> **РЕВИЗИЯ 2.** Раздел переписан по результатам приёмки и диагностики (см. пометку о пересмотре в шапке). Ключевые изменения: (а) `Gesture.Exclusive` вместо `Gesture.Race`; (б) согласованные пороги без «мёртвой зоны»; (в) привязка к нативному скроллу через `Gesture.Native()` вместо неработающего `blocksExternalGesture(<ref FlashList>)`. Схема §3.1 сохранена; меняется только техническая реализация ветвей.

### 3.1. Схема

> **Отметка о реализации (РЕВИЗИЯ 2, §3.2).** Из двух разрешённых вариантов связи выбран **`Gesture.Native()` вокруг существующего `FlashList`** (а не переход на `Animated.ScrollView`): `FlashList` ~2.3.2 экспортирует `getNativeScrollRef()`, host instance находится, виртуализация и производительность на бюджетных Android сохраняются. При этом relation выбран **`simultaneousWithExternalGesture(nativeScroll)`**, а не `requireExternalGestureToFail`: на Android нативный скролл при перехвате касания **активируется**, а не падает (см. [`NativeViewGestureHandler.kt`](node_modules/react-native-gesture-handler/android/src/main/java/com/swmansion/gesturehandler/core/NativeViewGestureHandler.kt:192) — `tryIntercept → activate()`), поэтому ожидание отказа нативного скролла застопорило бы вертикальный pan. Приоритет вертикали в самом верху обеспечивает **гейт `atTop`** (§3.2, `verticalSwipeEnabled`): пока список прокручен, вертикальный жест `.enabled(false)` и relation не мешает нативной прокрутке.

```mermaid
flowchart TD
    A[Палец на сетке календаря] --> B{Список заказов в самом верху}
    B -->|нет| C[Жест выключен - список прокручивается]
    B -->|да| D{Смещение строго вертикальное}
    D -->|нет| E[Горизонтальный жест - месяц или неделя]
    D -->|да| F[Вертикальный жест блокирует внешний скролл]
    F --> G{Дельта больше 40}
    G -->|вверх| H[expandWeek]
    G -->|вниз| I[collapseToMonth]
    G -->|меньше| J[Ничего - список не сдвинулся]
```

### 3.2. Где и что делается

- **Новый вертикальный жест — в** [`src/features/orders/components/CalendarMonth.tsx`](src/features/orders/components/CalendarMonth.tsx:108) рядом с существующим `panGesture`:
  - активация по вертикали: `activeOffsetY([-20, 20])`;
  - отказ при явно горизонтальном движении: `failOffsetX([-20, 20])` — порог отказа **не меньше** вертикального порога активации. Прежнее `failOffsetX([-16, 16])` при `activeOffsetY([-24, 24])` давало «мёртвую зону»: чуть диагональный свайп пальцем (16–20 pt) гасил вертикальный жест раньше активации, а горизонтальный ещё не включался (находка Р3);
  - связь с нативным скроллом: у `FlashListRef` нет `handlerTag`, поэтому `.blocksExternalGesture(<ref FlashList>)` регистрирует relation с `-1` и молча отбрасывается (находка Р2). Вместо этого `FlashList` оборачивается `GestureDetector` с `Gesture.Native()`, и вертикальный жест связывается с этим нативным жестом через `.requireExternalGestureToFail(nativeScroll)` (приоритет вертикали) либо `.simultaneousWithExternalGesture(nativeScroll)` — тогда relation получает валидный тег и регистрируется нативно, и Android-скролл не гасит жест (находка Р1);
  - в worklet остаётся только сравнение чисел и `runOnJS`, как в [`CalendarMonth.tsx:112`](src/features/orders/components/CalendarMonth.tsx:112) (расчёты дат на UI-потоке запрещены — см. комментарий [`CalendarMonth.tsx:93`](src/features/orders/components/CalendarMonth.tsx:93));
  - в JS-потоке — `handleVerticalSwipe(translationY, translationX)`: результат `verticalSwipeIntent(...)`; `'expand'` → `onExpandWeek(selectedDate)`; `'collapse'` → `onCollapseWeek()`; иначе ничего;
  - композиция: вместо `Gesture.Race(...)` — `Gesture.Exclusive(verticalPanGesture, panGesture)` в `GestureDetector` [`CalendarMonth.tsx:247`](src/features/orders/components/CalendarMonth.tsx:247): вертикаль приоритетна, активируется ровно один жест, горизонталь срабатывает только после явного отказа вертикали;
  - новые пропсы компонента: `onExpandWeek`/`onCollapseWeek` уже есть [`CalendarMonth.tsx:49`](src/features/orders/components/CalendarMonth.tsx:49) и [`CalendarMonth.tsx:51`](src/features/orders/components/CalendarMonth.tsx:51); добавляются пропс гейта `verticalSwipeEnabled: boolean` и опциональный нативный жест скролла для регистрации external-relation.
- **Гейт «список в самом верху» — в** [`src/app/(tabs)/calendar.tsx`](src/app/(tabs)/calendar.tsx:216):
  - `FlashList` получает `onScroll` и `scrollEventThrottle={16}`; в `useRef` хранится `atTop` (`event.nativeEvent.contentOffset.y <= 0`);
  - `verticalSwipeEnabled = atTop && (viewMode === 'month' || viewMode === 'week')`, значение передаётся в `CalendarMonth` [`calendar.tsx:229`](src/app/(tabs)/calendar.tsx:229);
  - пока `verticalSwipeEnabled === false`, жест `.enabled(false)` — вертикальная прокрутка списка работает без изменений. Гейт — **дополнительная** защита, а не единственный механизм: он не заменяет external-relation, потому что `blocksExternalGesture` с `FlashListRef` не работает (находка Р2).
- **Связь с нативным скроллом — правильная привязка (пересмотрено).** Вместо неработающего `.blocksExternalGesture(<ref FlashList>)` нативный скролл оборачивается в RNGH-жест (`Gesture.Native()`), у которого есть валидный `handlerTag`; external-relation регистрируется нативно. **Запасной вариант, если привязка через `Gesture.Native()` окажется несовместимой с текущей версией** [`@shopify/flash-list` ~2.3.2](package.json:33): перевести список на `Animated.ScrollView` с `nestedScrollEnabled` и тем же `Gesture.Native()`-обёртыванием, сохранив выборку и рендер строк. Оба варианта обязательно проверяются на устройстве (§11).

### 3.3. Почему это не ломает прокрутку списка заказов

- **Область.** Жест детектируется на сетке и заголовке месяца ([`CalendarMonth.tsx:225`](src/features/orders/components/CalendarMonth.tsx:225)), а не на строках заказа [`calendar.tsx:221`](src/app/(tabs)/calendar.tsx:221): свайп по строке списка вертикальный жест не запускает.
- **Приоритет оси.** `Gesture.Exclusive(vertical, horizontal)` даёт вертикали приоритет и убирает «мёртвую зону»: горизонтальный переход месяца/недели срабатывает только если вертикальный жест уже отказал на явном горизонтальном движении, но не гасит вертикальный диагональный свайп.
- **Состояние.** Пока список прокручен (не вверху), вертикальный жест выключен — прокрутка списка неприкосновенна.
- **Связь с нативным скроллом.** Нативный скролл обёрнут в `Gesture.Native()` и связан с вертикальным жестом через `requireExternalGestureToFail`/`simultaneousWithExternalGesture`: relation регистрируется нативно (в отличие от `blocksExternalGesture(FlashListRef)`), поэтому нативный контейнер на Android не гасит вертикальный жест (находка Р1).
- **Порог.** Даже вверху переключение вида требует дельты > 40 точек; мелкие движения не меняют ни вид, ни позицию списка.
- **Горизонталь не деградирует.** Пороги отказа/активации согласованы так, что горизонтальное движение отдаётся существующему переходу месяца/недели, а вертикальное — переключению вида; оба сценария сохраняются.

### 3.4. Тесты разграничения

- чистая функция `verticalSwipeIntent(translationY, translationX, enabled) → 'expand' | 'collapse' | null` рядом с логикой жеста (юнит-тесты в [`src/features/orders/__tests__/calendar.test.ts`](src/features/orders/__tests__/calendar.test.ts)): пороги дельты, отказ при горизонтали, отказ при `enabled === false`;
- регрессия: существующие тесты `shiftCalendarMonth`/`stepCalendarWeek` и календарных выборок остаются зелёными.

---

## 4. Контракты: маршрут и регистрация

### 4.1. Новый экран `src/app/calendar-settings.tsx`

Тонкий маршрут по образцу [`profile.tsx`](src/app/profile.tsx:118):

- при недоступной базе — «Данные недоступны в этом режиме» (как [`profile.tsx:119`](src/app/profile.tsx:119));
- в остальном — содержимое экрана настроек календаря (§5);
- заголовок «Настройки календаря» + кнопка «Назад» (по образцу [`profile.tsx:154`](src/app/profile.tsx:154)).

### 4.2. Регистрация

- файл регистрируется в **корневом** [`src/app/_layout.tsx`](src/app/_layout.tsx:52) строкой `<Stack.Screen name="calendar-settings" />` рядом с [`profile.tsx`](src/app/_layout.tsx:80);
- сетка/вкладки не меняются: пять табов остаются [`_layout.tsx:50`](src/app/(tabs)/_layout.tsx:50);
- переход: кнопка-иконка в шапке календаря [`calendar.tsx:226`](src/app/(tabs)/calendar.tsx:226) вызывает `router.push('/calendar-settings')`; при недоступном маршруте вести не нужно — проверка через `hasRoute` [`calendar.tsx:55`](src/app/(tabs)/calendar.tsx:55), как для остальных переходов.

### 4.3. Кнопка-иконка в шапке

- `Ionicons` **без текста**, например `settings-outline`, с обязательным `accessibilityLabel="Настройки календаря"` и `accessibilityRole="button"`, зона нажатия ≥ [`hitSlopSize`](src/ui/theme.ts:81);
- размещается в одной строке с заголовком «Календарь» [`calendar.tsx:226`](src/app/(tabs)/calendar.tsx:226) (в обёртке `styles.headerRow`, стиль добавляется рядом с `styles.title` [`calendar.tsx:416`](src/app/(tabs)/calendar.tsx:416));
- образец иконки-кнопки без текста — [`Ionicons`](src/app/(tabs)/_layout.tsx:1) в проекте; текстовые кнопки шапки «Сегодня» [`index.tsx:214`](src/app/(tabs)/index.tsx:214) не трогаются.

---

## 5. Контракты: экран настроек календаря (блоки A/B/C/D/E)

Экран собирается из секций по образцу `Section` в [`profile.tsx:1289`](src/app/profile.tsx:1289):

1. **Дневной лимит** — перенесённая карточка [`profile.tsx:283`](src/app/profile.tsx:283) целиком: поле `Дневной лимит заказов`, кнопка «Сохранить лимит», переключатель «Показывать лимит в календаре». Разбор ввода — существующий `parseDailyLimit` [`profile.tsx:94`](src/app/profile.tsx:94); запись — `api.setSetting('daily_order_limit', …)` [`profile.tsx:226`](src/app/profile.tsx:226) и `'daily_order_limit_enabled'` [`profile.tsx:244`](src/app/profile.tsx:244). Из [`SettingsSection`](src/app/profile.tsx:194) блок удаляется, вызов [`profile.tsx:162`](src/app/profile.tsx:162) убирается.
2. **Значимые даты** — перенесённый переключатель [`calendar.tsx:246`](src/app/(tabs)/calendar.tsx:246) с текстом и обработчиком `toggleSignificantDates` [`calendar.tsx:189`](src/app/(tabs)/calendar.tsx:189); запись `api.setSetting('calendar_significant_dates_enabled', next)` [`calendar.tsx:194`](src/app/(tabs)/calendar.tsx:194). Рядом — **превью-пример** (§2 п. 11): статичная ячейка с маркером значимой даты.
3. **Выходные дни (блок D)** — управление списком конкретных дат (§6): добавление даты, список выходных рядом с выбранным месяцем/диапазоном, удаление; необязательная заметка. Здесь же — предупреждающая подпись «Выходной — подсказка, заказ сохранить можно».
4. **Подсказки о лимите** — перенесённый текст с календаря [`calendar.tsx:305`](src/app/(tabs)/calendar.tsx:305): «Дневной лимит: N. Новые заказы можно добавлять при любой загрузке» и ветка «Дневной лимит выключен…».
5. **Легенда загрузки (развилка R1, §8)** — либо здесь (вариант 1), либо остаётся на экране календаря в компактном виде (вариант 2).

С экрана календаря при этом удаляются: карточка значимых дат [`calendar.tsx:246`](src/app/(tabs)/calendar.tsx:246) и текстовый блок лимита [`calendar.tsx:305`](src/app/(tabs)/calendar.tsx:305). Список заказов дня, карточка загрузки дня [`calendar.tsx:307`](src/app/(tabs)/calendar.tsx:307) и блок значимых дат дня [`calendar.tsx:357`](src/app/(tabs)/calendar.tsx:357) остаются.

---

## 6. Контракты: выходные дни (данные / схема / миграция)

### 6.1. Таблица `calendar_holidays` в [`schema.ts`](src/data/schema.ts:705)

```ts
/**
 * Выходные дни мастерской (правка №2, блок D). Выходной — конкретная дата
 * `YYYY-MM-DD`, а не день недели: повторяющихся правил нет. Дата уникальна,
 * поэтому повторное добавление не плодит строки (ключ нормализации — сама
 * каноническая дата `DateOnly`). Справочник ведётся в настройках календаря.
 */
export const calendarHolidays = sqliteTable(
  'calendar_holidays',
  {
    id: text('id').primaryKey(),
    /** Конкретная дата выходного, `YYYY-MM-DD`; уникальна. */
    date: text('date').notNull(),
    /** Необязательная заметка: почему день выходной. */
    note: text('note'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [uniqueIndex('idx_calendar_holidays_date').on(table.date)],
);
```

- тип `DateOnly` — тот же календарный формат, что у `orders.due_date` [`schema.ts:540`](src/data/schema.ts:540) и `client_significant_dates.date` [`schema.ts:289`](src/data/schema.ts:289);
- таблица добавляется в [`ALL_TABLES`](src/data/schema.ts:866) — забытая таблица там молча пропускает проверки диагностики [`diagnostics.ts:24`](src/data/diagnostics.ts:24);
- экспортируются типы `CalendarHoliday` / `NewCalendarHoliday` рядом с остальными [`schema.ts:941`](src/data/schema.ts:941); внешних ключей и связей нет — таблица самодостаточна.

### 6.2. Миграция `0010` (следующий номер после `0009`)

- файл `src/data/migrations/0010_calendar_holidays.sql`, тег `0010_calendar_holidays`; генерируется командой `npm run db:generate` (drizzle-kit + сборка бандла), вручную `bundle.generated.ts` не правится [`bundle.generated.ts:1`](src/data/migrations/bundle.generated.ts:1); запись `idx = 10` добавляется в [`meta/_journal.json`](src/data/migrations/meta/_journal.json:74);
- миграция **аддитивная**: только `CREATE TABLE` и `CREATE UNIQUE INDEX`, без `DROP`/`DELETE` и без backfill — существующие данные не трогаются;
- ожидаемый SQL:

```sql
CREATE TABLE `calendar_holidays` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_calendar_holidays_date` ON `calendar_holidays` (`date`);
```

- **миграционных тестов ожидается прогон:** новый `src/data/__tests__/migration-0010.test.ts` по образцу [`migration-0009.test.ts`](src/data/__tests__/migration-0009.test.ts:1) (ключ `m0010` в бандле, запись `idx = 10` в журнале, SQL аддитивен, данные других таблиц не тронуты), плюс существующие [`migration-integrity.test.ts`](src/data/__tests__/migration-integrity.test.ts) и [`migrations.test.ts`](src/data/__tests__/migrations.test.ts) остаются зелёными.

### 6.3. Репозиторий `src/data/repositories/calendarHolidays.ts`

```ts
/** Контракт справочника выходных дней: только конкретные даты. */
export interface CalendarHolidaysRepository {
  /** Выходные в диапазоне включительно, по возрастанию даты. */
  list(range: { from: DateOnly; to: DateOnly }): Promise<DateOnly[]>;
  /** Ставит дату выходной; повторный вызов идемпотентен (уникальный индекс). */
  add(date: DateOnly, note?: string | null): Promise<void>;
  /** Снимает выходной по дате. Отсутствующая дата — не ошибка. */
  remove(date: DateOnly): Promise<void>;
}
```

- приём как у соседних репозиториев: `createX(db, deps)` c `deps.createId`/`deps.now` [`service.ts:79`](src/features/orders/service.ts:79); `upsert` через `.onConflictDoUpdate`/`onConflictDoNothing` по уникальному `date`, как в [`settings.ts:400`](src/data/settings.ts:400);
- валидация даты — существующей схемой формата `DateOnly` (по образцу `orderSignificant*Schema` в [`validation.ts`](src/data/repositories/validation.ts:139)); ошибки — через `validationError` [`repositories/types.ts`](src/data/repositories/types.ts:1);
- репозиторий добавляется в [`OrdersService`](src/features/orders/service.ts:44) полем `calendarHolidays` и собирается в [`service.ts:92`](src/features/orders/service.ts:92).

### 6.4. Хуки, кэш и стор

- ключ выборки: `holidaysQueryKey(month)` в [`src/features/orders/keys.ts`](src/features/orders/keys.ts:47) по образцу `calendarQueryKey` [`keys.ts:80`](src/features/orders/keys.ts:80); префикс `holidays|`;
- стор: срез `holidays: Record<string, DateOnly[]>` + `loadHolidays(month)` и `setHoliday(date, isHoliday)` в [`store.ts`](src/features/orders/store.ts:556) рядом с `setSetting`; после мутации инвалидируется только выборка выходных (заказы и настройки не перечитываются);
- хуки в [`hooks.ts`](src/features/orders/hooks.ts:131): `useCalendarHolidays(month): ReadonlySet<DateOnly>` (по образцу `useCalendarOrders`) и `useToggleCalendarHoliday()` (защита от повторного submit через `useMutation` [`hooks.ts:214`](src/features/orders/hooks.ts:214)).

### 6.5. Подсветка в сетке

- `CalendarMonth` получает пропсы `holidayDays?: ReadonlySet<DateOnly>` и `showHolidays?: boolean` рядом с `significantDateDays` [`CalendarMonth.tsx:59`](src/features/orders/components/CalendarMonth.tsx:59);
- ячейка [`CalendarMonth.tsx:153`](src/features/orders/components/CalendarMonth.tsx:153) получает дополнительный фоновый тон `LOAD_COLORS`-независимый: `styles.holiday` на основе `palette.holidaySoft` [`theme.ts:12`](src/ui/theme.ts:12), плюс подпись в `dayLabel` [`CalendarMonth.tsx:134`](src/features/orders/components/CalendarMonth.tsx:134) — «Выходной»;
- порядок слоёв сохраняется как у значимых дат: фон выходного не перекрывает рамку «сегодня» [`CalendarMonth.tsx:193`](src/features/orders/components/CalendarMonth.tsx:193) и рамку/фон выбранного дня [`CalendarMonth.tsx:192`](src/features/orders/components/CalendarMonth.tsx:192);
- данные подсветки считаются в [`calendar.tsx`](src/app/(tabs)/calendar.tsx:177) аналогично `significantDays`: `const holidayDays = useCalendarHolidays(month)`.

### 6.6. Предупреждение в мастере (не запрет)

- в [`OrderWizard.tsx`](src/features/orders/components/OrderWizard.tsx:94) вычисляется `holidayMonth = startOfMonthDateOnly(draft.dueDate)` и `isHoliday = holidays.has(draft.dueDate)`;
- в шаг деталей [`WizardDetailsStep`](src/features/orders/components/wizard/WizardSteps.tsx:248) рядом с полем даты выдачи [`WizardSteps.tsx:280`](src/features/orders/components/wizard/WizardSteps.tsx:280) добавляется `WizardHint` с предупреждением «Дата на выходном дне. Заказ всё равно можно сохранить»;
- **кнопка «Сохранить заказ» не блокируется**, `evaluateOrderDraft` [`orderWizard.ts:94`](src/features/orders/orderWizard.ts:94) не меняется; предупреждение информационное;
- поведение — ровно как у подсказки о предоплате: подсказка, а не отказ.

---

## 7. Изменения UI (сводная карта)

| Файл | Что меняется | Ориентир |
|---|---|---|
| [`src/features/orders/components/CalendarMonth.tsx`](src/features/orders/components/CalendarMonth.tsx:65) | убрать кнопки «Развернуть неделю»/«К месяцу»; добавить вертикальный жест и `Gesture.Exclusive(vertical, horizontal)` (РЕВИЗИЯ 2); пропсы `verticalSwipeEnabled`, `holidayDays`, `showHolidays`; легенда — точка развилки | [`:294`](src/features/orders/components/CalendarMonth.tsx:294), [`:303`](src/features/orders/components/CalendarMonth.tsx:303), [`:247`](src/features/orders/components/CalendarMonth.tsx:247), [`:354`](src/features/orders/components/CalendarMonth.tsx:354) |
| [`src/app/(tabs)/calendar.tsx`](src/app/(tabs)/calendar.tsx:78) | гейт свайпа по позиции списка; кнопка-иконка настроек в шапке; удалить карточку значимых дат и текст лимита; подсветка выходных; переход на `calendar-settings` | [`:226`](src/app/(tabs)/calendar.tsx:226), [`:246`](src/app/(tabs)/calendar.tsx:246), [`:305`](src/app/(tabs)/calendar.tsx:305), [`:216`](src/app/(tabs)/calendar.tsx:216) |
| `src/app/calendar-settings.tsx` | новый экран: лимит, значимые даты с превью, выходные, подсказки о лимите, точка легенды | новый файл |
| [`src/app/_layout.tsx`](src/app/_layout.tsx:52) | регистрация `<Stack.Screen name="calendar-settings" />` | [`:80`](src/app/_layout.tsx:80) |
| [`src/app/profile.tsx`](src/app/profile.tsx:118) | удалить блок лимита из `SettingsSection` и её вызов | [`:194`](src/app/profile.tsx:194), [`:162`](src/app/profile.tsx:162) |
| [`src/ui/theme.ts`](src/ui/theme.ts:12) | токены `holiday`, `holidaySoft` | [`:43`](src/ui/theme.ts:43) |
| [`src/features/orders/components/wizard/WizardSteps.tsx`](src/features/orders/components/wizard/WizardSteps.tsx:248) | неблокирующее предупреждение у даты выдачи | [`:280`](src/features/orders/components/wizard/WizardSteps.tsx:280) |
| [`src/features/orders/components/OrderWizard.tsx`](src/features/orders/components/OrderWizard.tsx:50) | вычисление `isHoliday`, прокидывание в шаг деталей | [`:94`](src/features/orders/components/OrderWizard.tsx:94) |

---

## 8. Развилка R1: легенда загрузки — вариант 1 / вариант 2

**Источник развилки:** подпись и цветовая легенда под сеткой — [`CalendarMonth.tsx:354`](src/features/orders/components/CalendarMonth.tsx:354), подпись [`CalendarMonth.tsx:349`](src/features/orders/components/CalendarMonth.tsx:349), метки [`calendar.ts:18`](src/features/orders/calendar.ts:18) (`CALENDAR_LOAD_LABELS`) и цвета [`CalendarMonth.tsx:27`](src/features/orders/components/CalendarMonth.tsx:27) (`LOAD_COLORS`).

### 8.1. Вариант 1 — легенда переносится в настройки календаря

Легенда (`CALENDAR_LOAD_LABELS` + `LOAD_COLORS` + пример ячейки) целиком живёт на экране `calendar-settings`; с сетки подпись и легенда убираются. Плюс: календарь чище, сетка компактнее. Минус: значения категорий загрузки нужно вспоминать «по памяти» или заглядывать в настройки.

### 8.2. Вариант 2 — легенда остаётся на экране календаря в компактном виде

Легенда остаётся под сеткой, но сжимается: только метки `○ • ◆ !` [`CalendarMonth.tsx:21`](src/features/orders/components/CalendarMonth.tsx:21) и короткий текст, без дублирования подписи [`CalendarMonth.tsx:349`](src/features/orders/components/CalendarMonth.tsx:349). Плюс: расшифровка рядом с данными. Минус: нижняя часть карточки календаря остаётся загруженной.

### 8.3. Точка решения (обязательная пометка)

- **Ни один вариант не считается обязательным заранее.** Выбор определяется **визуальным сравнением на телефоне (Expo Go)**, а не этим документом.
- Реализация обязана сохранить структуру так, чтобы оба варианта собирались без переделки данных и навигации: легенда выносится в отдельный презентационный компонент (например `CalendarLoadLegend`), который используется либо в настройках (вариант 1), либо под сеткой (вариант 2); сама `CalendarMonth` получает пропс `showLoadLegend?: boolean`.
- Критерий сравнения на устройстве: (а) читается ли сетка при полной высоте карточки; (б) не теряется ли связь метки и её значения; (в) как выглядит подпись при большом системном шрифте (учитывая `fontScale` [`CalendarMonth.tsx:85`](src/features/orders/components/CalendarMonth.tsx:85)).
- До решения оба рендера **не удаляются**; в коде ставится явный маркер развилки комментарием со ссылкой на этот раздел.

---

## 9. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Данные (схема) | [`src/data/__tests__/schema.test.ts`](src/data/__tests__/schema.test.ts) | `calendar_holidays` присутствует в `ALL_TABLES`; уникальный индекс по `date` |
| Данные (миграция) | `src/data/__tests__/migration-0010.test.ts` | SQL аддитивен; ключ `m0010`; запись `idx = 10`; чужие данные не тронуты — по образцу [`migration-0009.test.ts`](src/data/__tests__/migration-0009.test.ts:1) |
| Данные (репозиторий) | `src/data/__tests__/calendarHolidays.test.ts` | `add` идемпотентен (уникальность), `list` возвращает диапазон по возрастанию, `remove` снимает дату, `remove` отсутствующей не падает |
| Фича (жест) | [`src/features/orders/__tests__/calendar.test.ts`](src/features/orders/__tests__/calendar.test.ts) | `verticalSwipeIntent`: пороги ±40, отказ при горизонтали, отказ при выключенном гейте; пороги отказа/активации согласованы (нет «мёртвой зоны» 16–20 pt, РЕВИЗИЯ 2) |
| Фича (кэш/хуки) | [`src/features/orders/__tests__/store.test.ts`](src/features/orders/__tests__/store.test.ts) | `loadHolidays`/`setHoliday`: публикация и инвалидация только выборки выходных; ошибка записи не меняет кэш |
| Фича (мастер) | [`src/features/orders/__tests__/orderWizard.test.ts`](src/features/orders/__tests__/orderWizard.test.ts) | предупреждение о выходном **не блокирует** сохранение; `evaluateOrderDraft` результат тот же |
| Настройки | [`src/features/orders/__tests__/profileSettings.test.ts`](src/features/orders/__tests__/profileSettings.test.ts) | существующий `parseDailyLimit` переиспользуется без изменений |

Правило проекта: тесты не подменяют SQL независимой копией запросов — интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде [`node-sqlite`](src/data/__tests__/support/node-sqlite.ts:1).

---

## 10. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
npm run db:generate   # только при создании миграции 0010
```

- для новых данных — **прогон миграционных тестов**: `npx jest src/data/__tests__/migration-0010.test.ts src/data/__tests__/migration-integrity.test.ts src/data/__tests__/migrations.test.ts`;
- полный гейт `npm run check` (typecheck + lint + format + jest) [`package.json:21`](package.json:21) — перед завершением цикла;
- ручной прогон на устройстве (Expo Go / Android) — сценарий §11.

---

## 11. Критерии приёмки

- [ ] Кнопки «Развернуть неделю» и «К месяцу» удалены; вид переключается свайпом вверх/вниз по сетке.
- [ ] **Разделение жестов корректно (РЕВИЗИЯ 2):** вертикальный свайп срабатывает (collapse/expand), в т.ч. при слегка диагональном движении пальцем; свайп по сетке при списке не вверху **не** запускается; свайп по строке заказа **не** переключает вид; вертикальная прокрутка списка заказов не ломается; горизонтальный переход месяца/недели работает как раньше. Проверено на устройстве с `Gesture.Exclusive` и привязкой к нативному скроллу через `Gesture.Native()`.
- [ ] Стрелки ‹ › и диапазон недели в режиме недели сохранены [`CalendarMonth.tsx:270`](src/features/orders/components/CalendarMonth.tsx:270).
- [ ] В шапке календаря на уровне заголовка «Календарь» есть кнопка-иконка `Ionicons` **без текста** с `accessibilityLabel`.
- [ ] Маршрут `calendar-settings` существует и зарегистрирован в корневом [`_layout.tsx`](src/app/_layout.tsx:52); таб-бар остаётся из пяти вкладок.
- [ ] Блок дневного лимита удалён из профиля [`profile.tsx:194`](src/app/profile.tsx:194) и работает на новом экране.
- [ ] Переключатель значимых дат перенесён на новый экран; **слой подсветки значимых дат в календаре сохранён**, добавлен превью-пример.
- [ ] Подсказки о лимите (включая цветовую легенду согласно развилке) перенесены/сохранены по выбранному варианту §8.
- [ ] Миграция `0010` аддитивна, добавляет таблицу `calendar_holidays` и уникальный индекс по дате; существующие данные не изменены.
- [ ] Выходные дни подсвечиваются в сетке отдельным токеном `palette.holiday`.
- [ ] В `OrderWizard` при дате на выходном дне показывается **предупреждение, а не запрет**; сохранение возможно; доменная логика заказов не изменена.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` — зелёные; миграционные тесты пройдены.
- [ ] Руками на устройстве проверено разделение жестов (свайп не ломает прокрутку списка заказов); решение по легенде зафиксировано по результату показа в §8.3.

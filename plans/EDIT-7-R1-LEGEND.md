# Правка №2, РЕВИЗИЯ 3 (R1). Легенда загрузки: содержание и размещение

> Ревизионная спецификация к правке №2 пакета UI-REVAMP. Это **РЕВИЗИЯ**, а не новый этап: она развивает развилку **R1** (где живёт легенда загрузки), оставленную открытой в базовой спецификации [plans/EDIT-7-CALENDAR-SETTINGS.md](plans/EDIT-7-CALENDAR-SETTINGS.md). Реестр правок — [plans/UI-REVAMP.md](plans/UI-REVAMP.md) (пункт №2, файл EDIT-7). Формат и конвенции документа — по образцу [plans/EDIT-1-ORDER-EDIT.md](plans/EDIT-1-ORDER-EDIT.md) и разделов §1–§11 самой EDIT-7.

> **Статус: спецификация готова.** Дата: 2026-12-23. Ожидает ревью заказчика. Отношение к EDIT-7 — **пересмотр R1** (раздел §8 базовой спецификации): правило проекта «не переоткрывать завершённые этапы; не удалять выполненные пункты» — EDIT-7 остаётся со статусом «готова», изменение фиксируется пометкой о пересмотре (РЕВИЗИЯ 3) в шапке EDIT-7 со ссылкой на этот документ. Реализация — режим **Code ui** (визуальный слой). Доменные данные не трогаются.

> **Решение заказчика по результату показа в Expo Go.** Развилка R1 **закрыта в пользу «оба варианта остаются»**: компонент поддерживает и размещение «в настройках», и «компактно на экране». При этом содержание и размещение легенды дорабатываются (требования A и B ниже). Структурная развилка (один компонент, две точки вызова) сохраняется — см. §2, решение №1.

> **Базовая спецификация не переоткрывается.** Пункты §8.1/§8.2 EDIT-7 и все выполненные пункты §11 остаются историческим следом; настоящий документ только уточняет их.

---

## 1. Границы и цель (in/out of scope)

**Сквозной сценарий.** Кондитер открывает календарь: под датой с заказами видит число и метку загрузки, а под пустым днём — ровно один `0` без лишнего кружка; легенда под сеткой стала одной строкой из трёх подсказок. В «Настройках календаря» блок легенды встроен в конец блока «Дневной лимит», появляется при включённом лимите и исчезает при выключенном.

**Объём правки (in scope) — только визуальный слой легенды и её размещение в настройках:**

- **A1.** В легенде убрать визуальный значок (кружок) для категории «нет заказов»; из подсказки убрать слова «Нет заказов» вообще. В легенде остаются **три** подсказки: **«Есть место», «Плотно», «Перегруз»**.
- **A2.** В сетке календаря для дня без заказов под датой показывается **всегда один ноль (`0`), без значения-кружка**. Сейчас под датой рисуется «метка категории + число», и для пустого дня получается кружок рядом с нулём — это дублирует ноль и вводит в заблуждение.
- **A3.** За счёт A1–A2 легенда в календаре компактна — **одна строка** вместо двух.
- **B4.** Блок легенды (сейчас отдельная секция `LoadLegendSection` на экране `calendar-settings`) переносится **внутрь блока «Дневной лимит»** и присоединяется **внизу** этого блока — после переключателя «Показывать лимит в календаре».
- **B5.** Легенда в настройках **скрыта**, когда лимит в календаре выключен, и **появляется**, когда лимит включён (по текущему значению настройки `daily_order_limit_enabled`).

**Вне объёма (out of scope):**

- **домен загрузки не меняется**: [`CALENDAR_LOAD_LABELS`](src/features/orders/calendar.ts:18) и `CalendarLoadCategory` сохраняют категорию `empty` и её подпись «Нет заказов» — они используются вне легенды (заголовок карточки загрузки дня [`calendar.tsx:362`](src/app/(tabs)/calendar.tsx:362) и a11y-подпись дня [`CalendarMonth.tsx:238`](src/features/orders/components/CalendarMonth.tsx:238)); обоснование — §2, решение №2;
- **расчёт загрузки не трогается**: [`calculateCalendarDayLoad()`](src/features/orders/calendar.ts:52) и [`groupCalendarOrders()`](src/features/orders/calendar.ts:205) остаются как есть; `CalendarDayLoad` сохраняет `category: 'empty' | null`;
- **схема/миграция не меняются**: таблицы `settings` и ключи настроек — вне объёма; новых ключей нет;
- **фоны ячеек не трогаются**: мягкий фон для `empty` [`LOAD_COLORS`](src/features/orders/components/CalendarLoadLegend.tsx:35) (`palette.surfaceMuted`) остаётся — решение №3;
- **структура R1 сохраняется**: оба варианта (легенда в настройках / легенда под сеткой) остаются рабочими — решение №1;
- иные экраны и другие спецификации пакета (EDIT-8…EDIT-13) не затрагиваются.

**Завершённый цикл EDIT-7 не переоткрывается**: его решения и реализация остаются историческим следом; изменение вносится пометкой о пересмотре (РЕВИЗИЯ 3) в шапке EDIT-7.

---

## 2. Ключевые решения и обоснования

1. **Оба варианта R1 сохраняются структурно.** Заказчик по результату показа в Expo Go решил: остаются **оба** размещения — легенда «в настройках» и «компактно на экране». Компонент [`CalendarLoadLegend`](src/features/orders/components/CalendarLoadLegend.tsx:83) продолжает быть единственной точкой правды: экран [`calendar-settings`](src/app/calendar-settings.tsx:1) вызывает его в полном виде (`variant="full"`), а [`CalendarMonth`](src/features/orders/components/CalendarMonth.tsx:450) — в компактном под сеткой при `showLoadLegend`. Переключение по-прежнему одно значение — [`LOAD_LEGEND_ON_CALENDAR`](src/features/orders/components/CalendarLoadLegend.tsx:54). Развилка не «выбрана», а «оставлена обе», как и указано в требованиях.

2. **Домен не меняется — правка остаётся в визуальном слое.** Категория `empty` и подпись «Нет заказов» из [`CALENDAR_LOAD_LABELS`](src/features/orders/calendar.ts:18) используются **вне** легенды: заголовок карточки загрузки выбранного дня [`calendar.tsx:362`](src/app/(tabs)/calendar.tsx:362) (там «Нет заказов» — уместная надпись для заголовка дня) и a11y-подпись ячейки [`CalendarMonth.tsx:238`](src/features/orders/components/CalendarMonth.tsx:238) (озвучивает категорию словами). Если удалить подпись из доменного словаря, сломаются оба сценария, а `Record<CalendarLoadCategory, string>` перестанет быть полным — часть домена получит пустые значения. Поэтому «убрать слова Нет заказов» выполняется **локально в легенде**: набор подсказок легенды строится из домена, но **без** категории `empty` (см. контракт §3). Домен, схема и миграция — вне объёма.

3. **Фоны ячеек не трогаются — убираем только значок (кружок).** Требование A2 говорит про **визуальный маркер категории** в подписи под датой, а не про фон. Мягкий фон пустого дня [`LOAD_COLORS.empty`](src/features/orders/components/CalendarLoadLegend.tsx:35) = `palette.surfaceMuted` остаётся: он не «дублирует ноль» и служит фоном ячейки. Изменяется только функция подписи [`countLabel`](src/features/orders/components/CalendarMonth.tsx:225): для `count === 0` возвращается ровно `'0'` без метки.

4. **«Ноль без кружка» — правило подписи, а не новый символ.** Сейчас [`countLabel`](src/features/orders/components/CalendarMonth.tsx:225) для включённого лимита возвращает `${LOAD_MARKS[category]} ${count}`, и пустой день даёт `○ 0`. Решение: если `count === 0`, подпись — `'0'` без метки, независимо от того, включён лимит (`category === 'empty'`) или выключен (`category === null`). Так «нет заказов» читается однозначно: один ноль, без кружка. Для `count > 0` метка категории сохраняется (в т.ч. `!` для «Перегруза»).

5. **Легенда — одна строка.** Легенда под сеткой [`CalendarMonth.tsx:450`](src/features/orders/components/CalendarMonth.tsx:450) сегодня рисует `CalendarLoadLegend` (компактный вариант) и состоит из элементов с `flexWrap` [`styles.legend`](src/features/orders/components/CalendarLoadLegend.tsx:106) — на узком экране подсказки переносятся на вторую строку. После сокращения до трёх подсказок (A1) и уменьшения ширины каждой (без слов «Нет заказов») легенда укладывается в **одну строку**; для гарантии `flexWrap: 'nowrap'` в компактном варианте (см. контракт §3).

6. **Размещение в настройках — внутри блока «Дневной лимит», а не отдельной секцией.** Сейчас легенда — самостоятельная секция [`LoadLegendSection`](src/app/calendar-settings.tsx:498) с заголовком «Обозначения загрузки в календаре». По B4 она переносится **вниз** карточки [`DailyLimitSection`](src/app/calendar-settings.tsx:141) — после [`styles.switchRow`](src/app/calendar-settings.tsx:248) с переключателем «Показывать лимит в календаре» (и сообщения результата [`message`](src/app/calendar-settings.tsx:270)). Отдельная секция удаляется; заголовок секции не нужен — легенда относится к тому же блоку, что и переключатель, и стоит сразу под ним.

7. **Видимость легенды в настройках — по `daily_order_limit_enabled`.** Согласно B5, легенда в блоке «Дневной лимит» показывается только при включённом лимите: `enabled === true`. Значение берётся из того же снимка настроек [`settings.values.daily_order_limit_enabled`](src/app/calendar-settings.tsx:156), который уже читает секция лимита. Отдельной подписи «легенда скрыта» не добавляется: при выключенном лимите блок лимита и так объясняет, что «календарь показывает только число заказов».

8. **Подсказка/подпись легенды остаётся официальной формулировкой.** Введённая в EDIT-7 подпись [`CalendarMonth.tsx:452`](src/features/orders/components/CalendarMonth.tsx:452) («Под датой — число заказов и отметка загрузки» / «…Дневной лимит выключен») сохраняется без изменений: она не содержит слов «Нет заказов» и соответствует новой подписи `countLabel` (число + отметка только при заказах).

---

## 3. Контракты: компонент `CalendarLoadLegend` (визуальный слой)

> Раздел описывает **только визуальный слой**. Домен (`calendar.ts`), схема (`schema.ts`) и миграции **не меняются** (§1). Все изменения — в [`src/features/orders/components/CalendarLoadLegend.tsx`](src/features/orders/components/CalendarLoadLegend.tsx:1), [`src/features/orders/components/CalendarMonth.tsx`](src/features/orders/components/CalendarMonth.tsx:1) и [`src/app/calendar-settings.tsx`](src/app/calendar-settings.tsx:1).

### 3.1. Набор подсказок легенды (A1)

```ts
/**
 * Категории, которые показывает ЛЕГЕНДА. Категория `empty` («нет заказов»)
 * исключена сознательно (РЕВИЗИЯ 3, требование A1): пустой день передаётся
 * только числом `0` под датой, а не значком в легенде. Домен
 * (`CALENDAR_LOAD_LABELS`) сохраняет `empty` для заголовка дня и a11y (§2 п. 2).
 */
export const LEGEND_LOAD_CATEGORIES: readonly CalendarLoadCategory[] = [
  'available',
  'full',
  'overloaded',
];
```

- [`CalendarLoadLegend`](src/features/orders/components/CalendarLoadLegend.tsx:83) строит `items` не из `Object.keys(CALENDAR_LOAD_LABELS)`, а из `LEGEND_LOAD_CATEGORIES`: ровно **три** подсказки «Есть место», «Плотно», «Перегруз».
- Порядок берётся из домена (`available → full → overloaded`) — как в `CALENDAR_LOAD_LABELS`, без дублирования строк: текст подписи по-прежнему `CALENDAR_LOAD_LABELS[category]`.
- Вариант `full` (настройки) показывает `метка — подпись` (как сейчас [`CalendarLoadLegend.tsx:95`](src/features/orders/components/CalendarLoadLegend.tsx:95)); вариант `compact` (календарь) — только подпись.
- `LOAD_MARKS.empty` остаётся в [`LOAD_MARKS`](src/features/orders/components/CalendarLoadLegend.tsx:27) (тип `Record<CalendarLoadCategory, string>` обязан быть полным), но в легенде не рисуется, потому что `empty` в набор не входит.

### 3.2. Подпись числа под датой (A2)

```ts
/** Число заказов. Пустой день — ровно `0` без значка категории (РЕВИЗИЯ 3, A2). */
const countLabel = (load: CalendarDayLoad | undefined): string => {
  if (load === undefined) return '…';
  if (load.count === 0) return '0';
  return load.category === null ? `${load.count}` : `${LOAD_MARKS[load.category]} ${load.count}`;
};
```

- Изменение — в [`countLabel`](src/features/orders/components/CalendarMonth.tsx:225). Для `count === 0` возвращается `'0'` безусловно: и при включённом лимите (`category === 'empty'`), и при выключенном (`category === null`). Кружок рядом с нулём исчезает.
- Для `count > 0` поведение сохраняется: при включённом лимите — `метка число`, при выключенном — только число.
- `countLabel` используется в сетке [`CalendarMonth.tsx:276`](src/features/orders/components/CalendarMonth.tsx:276) и в компактном списке дней [`CalendarMonth.tsx:427`](src/features/orders/components/CalendarMonth.tsx:427) — правка действует в обоих местах автоматически.

### 3.3. Одна строка (A3)

- Для компактного варианта гарантируется одна строка: в [`styles.legend`](src/features/orders/components/CalendarLoadLegend.tsx:106) вводится `flexWrap: 'nowrap'` для компактного варианта (метка `styles.legendCompact`), либо `flexWrap:'nowrap'` ставится на контейнер легенды под сеткой [`styles.legend` в `CalendarMonth`](src/features/orders/components/CalendarMonth.tsx:457). Полный вариант в настройках может переноситься (там широкая карточка и три подсказки укладываются по ширине).
- Сокращение до трёх подсказок (A1) — главный фактор компактности: ушла самая длинная подпись «Нет заказов».

### 3.4. Где показывается

- **В календаре (вариант «компактно на экране»).** [`CalendarMonth`](src/features/orders/components/CalendarMonth.tsx:450) рисует `CalendarLoadLegend` под сеткой при `showLoadLegend` и `withLoad`; экран передаёт `showLoadLegend` из [`LOAD_LEGEND_ON_CALENDAR`](src/features/orders/components/CalendarLoadLegend.tsx:54) [`calendar.tsx:67`](src/app/(tabs)/calendar.tsx:67). Пропсы `CalendarMonth` не меняются.
- **В настройках (вариант «в настройках»).** Легенда переносится внутрь [`DailyLimitSection`](src/app/calendar-settings.tsx:141) (§4); отдельная секция [`LoadLegendSection`](src/app/calendar-settings.tsx:498) и её вызов [`calendar-settings.tsx:134`](src/app/calendar-settings.tsx:134) удаляются.
- **Токены.** Новых токенов темы не требуется: цвета берутся из существующего [`LOAD_COLORS`](src/features/orders/components/CalendarLoadLegend.tsx:35). [`src/ui/theme.ts`](src/ui/theme.ts:1) не меняется.
- **Домен / схема / миграция — вне объёма**: новых таблиц, миграций и ключей настроек нет.

---

## 4. Изменения UI (сводная карта файлов и строк)

| Файл | Что меняется | Ориентир |
|---|---|---|
| [`src/features/orders/components/CalendarLoadLegend.tsx`](src/features/orders/components/CalendarLoadLegend.tsx:1) | новый экспорт `LEGEND_LOAD_CATEGORIES` (три категории, без `empty`); `CalendarLoadLegend` строит items из него; компактный вариант — одна строка (`flexWrap: 'nowrap'`); JSDoc про сохранение домена | [`LOAD_MARKS:27`](src/features/orders/components/CalendarLoadLegend.tsx:27), [`LOAD_COLORS:35`](src/features/orders/components/CalendarLoadLegend.tsx:35), [`CalendarLoadLegend:83`](src/features/orders/components/CalendarLoadLegend.tsx:83), [`styles.legend:106`](src/features/orders/components/CalendarLoadLegend.tsx:106) |
| [`src/features/orders/components/CalendarMonth.tsx`](src/features/orders/components/CalendarMonth.tsx:1) | `countLabel`: пустой день → `'0'` без метки; легенда остаётся под сеткой (одна строка) | [`countLabel:225`](src/features/orders/components/CalendarMonth.tsx:225), [`CalendarMonth.tsx:276`](src/features/orders/components/CalendarMonth.tsx:276), [`CalendarMonth.tsx:427`](src/features/orders/components/CalendarMonth.tsx:427), [`CalendarMonth.tsx:450`](src/features/orders/components/CalendarMonth.tsx:450) |
| [`src/app/calendar-settings.tsx`](src/app/calendar-settings.tsx:1) | легенда перенесена вниз [`DailyLimitSection`](src/app/calendar-settings.tsx:141) (после [`switchRow:248`](src/app/calendar-settings.tsx:248) и сообщения [`message:270`](src/app/calendar-settings.tsx:270)) и показывается при `enabled`; секция [`LoadLegendSection`](src/app/calendar-settings.tsx:498) и её вызов [`calendar-settings.tsx:134`](src/app/calendar-settings.tsx:134) удалены | `:130–134`, `:205`, `:248`, `:270`, `:498` |

**Домен, схема, миграция, тема — не меняются.** [`src/features/orders/calendar.ts`](src/features/orders/calendar.ts:1) и [`src/ui/theme.ts`](src/ui/theme.ts:1) остаются без правок.

---

## 5. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Фича (легенда) | [`src/features/orders/__tests__/calendar.test.ts`](src/features/orders/__tests__/calendar.test.ts) | `LEGEND_LOAD_CATEGORIES` содержит ровно три категории `available/full/overloaded`; категории `empty` в наборе нет; подписи берутся из `CALENDAR_LOAD_LABELS` |
| Фича (подпись дня) | [`src/features/orders/__tests__/calendar.test.ts`](src/features/orders/__tests__/calendar.test.ts) | пустой день даёт подпись `'0'` без метки категории — и при включённом лимите (`category === 'empty'`), и при выключенном (`category === null`); для `count > 0` метка сохраняется (`• 1`, `◆ 2`, `! 3`) |

- Тесты — обычные юнит-тесты на **чистых** данных: набор подсказок и правило подписи выносятся из TSX так, чтобы их можно было проверить без рендера (jest в проекте `testEnvironment: 'node'`, [`jest.config.js:9`](jest.config.js:9); тестовый матч — только `*.test.ts` [`jest.config.js:11`](jest.config.js:11)).
- Рекомендуемое размещение проверяемого правила: экспортировать `countLabel` (или чистую `formatDayCount(load)`) и `LEGEND_LOAD_CATEGORIES`; тогда проверки из таблицы выше выполняются напрямую, без тест-рендерера (в репозитории нет `react-test-renderer`).
- Видимость легенды в настройках (B5) — следствие ветвления по `enabled` в [`DailyLimitSection`](src/app/calendar-settings.tsx:141); проверяется визуально на устройстве (§7) и не требует нового тест-рендерера.
- Регрессия: существующие тесты [`calendar.test.ts`](src/features/orders/__tests__/calendar.test.ts) (сетка, свайпы, группировка) остаются зелёными; `calculateCalendarDayLoad`/`groupCalendarOrders` не меняются — их тесты не переписываются.

---

## 6. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

- полный гейт `npm run check` (typecheck + lint + format + jest) [`package.json:21`](package.json:21) — перед завершением цикла;
- ручной прогон на устройстве (Expo Go / Android) — сценарий §7;
- `npm run db:generate` **не нужен**: схема и миграции не меняются.

---

## 7. Критерии приёмки

- [ ] **A1.** В легенде нет значка (кружка) для «нет заказов»; слова «Нет заказов» в легенде отсутствуют; легенда содержит ровно **три** подсказки: «Есть место», «Плотно», «Перегруз».
- [ ] **A2.** В сетке календаря пустой день показывает под датой ровно один `0` без метки категории (ни кружка рядом с нулём, ни иного значка); при активном лимите (`category === 'empty'`) и при выключенном (`category === null`) результат одинаков — строго `0`.
- [ ] **A3.** Легенда в календаре под сеткой отображается **одной строкой** (без переноса на вторую).
- [ ] **B4.** Блок легенды перенесён **внутрь** блока «Дневной лимит» и присоединён **внизу** — после переключателя «Показывать лимит в календаре»; отдельной секции «Обозначения загрузки в календаре» на экране больше нет.
- [ ] **B5.** Легенда в настройках **скрыта**, когда лимит в календаре выключен (`daily_order_limit_enabled === false`), и **видима**, когда включён (`=== true`).
- [ ] **Домен не изменён.** [`CALENDAR_LOAD_LABELS`](src/features/orders/calendar.ts:18), `CalendarLoadCategory`, [`calculateCalendarDayLoad()`](src/features/orders/calendar.ts:52) и `CalendarDayLoad` остались как были; заголовок карточки загрузки дня [`calendar.tsx:362`](src/app/(tabs)/calendar.tsx:362) и a11y-подпись [`CalendarMonth.tsx:238`](src/features/orders/components/CalendarMonth.tsx:238) работают как раньше (в т.ч. «Нет заказов» для пустого дня).
- [ ] **Оба варианта R1 сохранены структурно.** Легенда остаётся единым компонентом [`CalendarLoadLegend`](src/features/orders/components/CalendarLoadLegend.tsx:83); компактный рендер под сеткой ([`CalendarMonth.tsx:450`](src/features/orders/components/CalendarMonth.tsx:450), [`LOAD_LEGEND_ON_CALENDAR`](src/features/orders/components/CalendarLoadLegend.tsx:54)) и полный рендер в настройках ([`DailyLimitSection`](src/app/calendar-settings.tsx:141)) оба работают; переключение — одно значение, без переделки данных и навигации.
- [ ] **Схема/миграции не тронуты**: новых таблиц, миграций и ключей настроек нет; [`src/ui/theme.ts`](src/ui/theme.ts:1) без изменений (цвета берутся из [`LOAD_COLORS`](src/features/orders/components/CalendarLoadLegend.tsx:35)).
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` — зелёные.
- [ ] Руками на устройстве (Expo Go): пустой день в календаре показывает один `0` без кружка; легенда под сеткой — одна строка из трёх подсказок; в настройках легенда стоит под переключателем «Показывать лимит в календаре», скрыта при выключенном лимите и появляется при включённом.

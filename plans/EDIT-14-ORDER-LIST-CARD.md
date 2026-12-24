# Правка №9. Единая карточка заказа

> Спецификация правки №9 реестра [UI-REVAMP](UI-REVAMP.md:33) (строка пакета №9, `EDIT-14`). Первая правка второго пакета; **основа** для [EDIT-15](EDIT-15-TODAY-SCREEN.md:1) (экран «Сегодня»), [EDIT-16](EDIT-16-CALENDAR-SCREEN.md:1) (экран «Календарь») и [EDIT-19](EDIT-19-ORDER-CARD.md:1) (карточка заказа). Ниже — границы, решения, контракт компонента и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код: [`src/features/orders/components/OrderListItem.tsx:40`](../src/features/orders/components/OrderListItem.tsx:40) (канон — карточка «Заказов»), [`src/features/orders/components/TodayOrderRow.tsx:43`](../src/features/orders/components/TodayOrderRow.tsx:43) (карточка «Сегодня»/«Календаря»), [`src/app/(tabs)/index.tsx:290`](../src/app/(tabs)/index.tsx:290) (использование на «Сегодня»), [`src/app/(tabs)/calendar.tsx:451`](../src/app/(tabs)/calendar.tsx:451) (`CalendarOrderRow`), [`src/app/(tabs)/orders.tsx:443`](../src/app/(tabs)/orders.tsx:443) (`OrderRow`), [`src/data/repositories/shared.ts:181`](../src/data/repositories/shared.ts:181) (`OrderSummary`), [`src/domain/balance.ts:1`](../src/domain/balance.ts:1) (`OrderBalance`), [`src/ui/Card.tsx:1`](../src/ui/Card.tsx:1), [`src/ui/MoneyText.tsx:1`](../src/ui/MoneyText.tsx:1).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране. После реализации исполнитель **останавливается до прогона** `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go. Только после подтверждения «выглядит как задумано» выполняются проверки (§6). При корректировках цикл повторяется с визуального гейта.

> **Не переоткрывает завершённые циклы.** Правки `EDIT-6`…`EDIT-13` завершены и закоммичены ([UI-REVAMP](UI-REVAMP.md:24)); их решения не пересматриваются. Учтены данности: EDIT-8 ввёл runtime-тему ([`useTheme`](../src/ui/ThemeProvider.tsx:1)/[`useThemedStyles`](../src/ui/useThemedStyles.ts:1)) — **любой новый UI строится только на ней**; деньги считает единственная доменная функция [`calculateOrderBalance()`](../src/domain/balance.ts:90) — карточки лишь **рисуют готовый баланс**, второй формулы нет.

---

## 1. Границы и цель

**Сквозной сценарий.** Один заказ выглядит **одинаково** на трёх экранах — «Сегодня», «Календарь», «Заказы»: имя клиента, строка метаданных (срок · статус · способ получения), полная сумма «Итого» и состояние оплаты (к остатку / оплачено / переплата). Кондитер не переучивается между экранами. На «Сегодня» к строке добавляется **полная сумма заказа** («Итого»), которой там сейчас нет.

**Текущее состояние (проверено по коду):**

- **две почти одинаковые карточки** и одна производная:
  - [`OrderListItem`](../src/features/orders/components/OrderListItem.tsx:40) — канон: показывает «Итого», строку `дата · статус · способ`, затем «К оплате»/«Переплата»/«Оплачено» (`styles.row`, `styles.money`);
  - [`TodayOrderRow`](../src/features/orders/components/TodayOrderRow.tsx:43) — та же разметка, но «Итого» показывается **только** в календарном контексте ([`TodayOrderRow.tsx:75`](../src/features/orders/components/TodayOrderRow.tsx:75)); на «Сегодня» полной суммы нет;
  - [`CalendarOrderRow`](../src/app/(tabs)/calendar.tsx:451) — обёртка: считает баланс через [`useOrderBalance`](../src/features/orders/hooks.ts:1) и рендерит `TodayOrderRow` с `context="calendar"`;
- три разных набора стилей дублируют друг друга (одни и те же `row/info/client/meta/money/moneyLabel`);
- **отсутствует** единый компонент: любое изменение строки требует правки в двух-трёх местах.

**Объём правки (in scope):**

- новый презентационный компонент [`src/features/orders/components/OrderListCard.tsx`](../src/features/orders/components/OrderListCard.tsx) как **единственный** источник разметки строки заказа (§3);
- всегда показывать **полную сумму «Итого»** во всех контекстах (§3, п. 2);
- перевести «Сегодня» ([`index.tsx:290`](../src/app/(tabs)/index.tsx:290)), «Календарь» ([`calendar.tsx:451`](../src/app/(tabs)/calendar.tsx:451)) и «Заказы» ([`orders.tsx:443`](../src/app/(tabs)/orders.tsx:443)) на общий компонент;
- удалить дубли `TodayOrderRow`/`OrderListItem` после перевода (§3, п. 5).

**Вне объёма (out of scope):**

- sticky-шапка и перенос CTA на «Сегодня» — [EDIT-15](EDIT-15-TODAY-SCREEN.md:1);
- смена набора статусов и чистка блоков календаря — [EDIT-16](EDIT-16-CALENDAR-SCREEN.md:1);
- компактные фильтры «Заказов» — [EDIT-17](EDIT-17-ORDERS-FILTERS.md:1);
- карточка самого заказа `/order/[id]` — [EDIT-19](EDIT-19-ORDER-CARD.md:1);
- правка домена баланса, репозиториев, ключей кэша и схемы — **не входят** (§3, п. 6).

**Границы итераций не переоткрываются.** Правки `EDIT-6`…`EDIT-13` и этапы 1–6 сохраняются; правка поставляется отдельным документом.

---

## 2. Ключевые решения и обоснования

1. **Канон стиля — карточка экрана «Заказы».** Именно [`OrderListItem`](../src/features/orders/components/OrderListItem.tsx:40) берётся за образец: он уже показывает полную сумму «Итого», строку `дата · статус · способ` и понятное состояние оплаты. Остальные экраны приводятся к нему, а не наоборот.

2. **Полная сумма «Итого» показывается всегда.** Требование правки: «на „Сегодня“ добавить полную сумму». В календарном контексте полная сумма появляется только при долге/переплате ([`TodayOrderRow.tsx:75`](../src/features/orders/components/TodayOrderRow.tsx:75)); это условие убирается — «Итого» выводится во всех контекстах. Источник — готовый доменный `balance.total` ([`calculateOrderBalance()`](../src/domain/balance.ts:90)); карточка **не считает** суммы.

3. **Один компонент, различаемый контекстом, а не три.** Различия между экранами сводятся к двум осям: **подпись срока** («сегодня/просрочено» на «Сегодня» против короткой даты на «Заказах»/«Календаре») и **раскладка** (строка на «Сегодня»/«Заказах» против колонки на «Календаре»). Обе оси выражаются одним пропом `context`, поэтому один компонент покрывает все экраны без второго рендера (§3, п. 3).

4. **Компонент живёт в `features/orders`, а не в `src/ui/`.** Обоснование: карточка зависит от доменных типов [`OrderSummary`](../src/data/repositories/shared.ts:181) и [`OrderBalance`](../src/domain/balance.ts:1), то есть от слоя данных/домена. Примитивы `src/ui/` намеренно бездоменные ([`Card`](../src/ui/Card.tsx:1), [`MoneyText`](../src/ui/MoneyText.tsx:1)); класть туда заказ-зависимую карточку нарушило бы правило зависимостей. Место — рядом с [`OrderListItem.tsx`](../src/features/orders/components/OrderListItem.tsx:1), где уже живут строки заказа.

5. **Дубли удаляются, а не сохраняются.** После перевода всех трёх экранов `TodayOrderRow` и `OrderListItem` удаляются (вместе с их стилями): держать две копии одной разметки — источник расхождений, который правка и устраняет. Тестов, привязанных к этим компонентам, в проекте нет (проверено поиском).

6. **Домен, данные и кэш не трогаются.** Компонент **презентационный**: принимает готовые `order` и `balance`, не знает про роутер и базу; переход в карточку передаёт экран через `onPress`. Ни [`calculateOrderBalance()`](../src/domain/balance.ts:90), ни репозитории, ни ключи кэша не меняются — поэтому **миграция и правки схемы не требуются**.

7. **UI строится на runtime-теме EDIT-8.** Стили — фабрика `createStyles(theme)` через [`useThemedStyles`](../src/ui/useThemedStyles.ts:1); прямые импорты `palette` запрещены.

---

## 3. Контракт компонента

Новый файл [`src/features/orders/components/OrderListCard.tsx`](../src/features/orders/components/OrderListCard.tsx):

```ts
import type { OrderBalance } from '@/domain/balance';
import type { OrderSummary } from '@/data/repositories/shared';
import type { DateOnly } from '@/lib/dates';

/** Где показывается строка: влияет на подпись срока и раскладку денег. */
export type OrderListCardContext = 'orders' | 'today' | 'calendar';

export type OrderListCardProps = {
  /** Сводка заказа из общего снимка (деньги не пересчитываются). */
  order: OrderSummary;
  /** Готовый доменный баланс на текущий день. */
  balance: OrderBalance;
  /** Контекст: 'orders'/'today' — строка, 'calendar' — колонка. */
  context: OrderListCardContext;
  /** Локальный «сегодня»: нужен только для контекста 'today'. */
  today?: DateOnly;
  /** Открывает карточку заказа; без обработчика карточка не кликабельна. */
  onPress?: (id: string) => void;
};

export function OrderListCard(props: OrderListCardProps): JSX.Element;
```

Правила отображения:

1. **Клиент.** `order.clientName` с обрезкой пробелов → пустое имя даёт «Без имени»; признак `order.clientArchived` даёт пометку «(архив)» (как в каноне).
2. **Строка метаданных** — `[статус, способ получения, срок], join(' · ')`:
   - статус — [`ORDER_STATUS_LABELS[order.status]`](../src/domain/orderStatus.ts:55);
   - способ — `pickup → «Самовывоз»`, `delivery → «Доставка»` (локальный словарь, как сейчас);
   - срок — при `context === 'today'`: [`describeDueDate(order.dueDate, today)`](../src/lib/dates.ts:1) + время `dueTime`; иначе — [`formatShortDate(order.dueDate)`](../src/lib/dates.ts:1) (+ время). Порядок сегментов — как в каноне: `дата · статус · способ`.
3. **Деньги** — только из готового `balance` (второй формулы нет):
   - «Итого» = `balance.total` — **всегда**;
   - далее ровно одна из ветвей, как в каноне ([`OrderListItem.tsx:64`](../src/features/orders/components/OrderListItem.tsx:64)):
     - `balance.due > 0` → «К оплате» = `balance.due`, тон `danger`, `size="title"`;
     - иначе `balance.isOverpaid` → «Переплата» = `balance.overpaid`, тон `success`;
     - иначе → «Оплачено» = `balance.total`, тон `success`.
4. **Раскладка:** `context === 'calendar'` — колонка (инфо сверху, деньги снизу, `maxWidth: '100%'`); иначе — строка (инфо слева, деньги справа, `maxWidth: '45%'`).
5. **Доступность:** корень — [`Card`](../src/ui/Card.tsx:1) с `onPress` (роль кнопки при наличии обработчика); числа дублируются текстом лейблов, цвет — не единственный носитель смысла.
6. **Без домена/данных:** никаких обращений к базе и роутеру; проп `today` обязателен только для `context === 'today'` (иначе не используется).

### 3.1. Перевод экранов

- «Сегодня»: [`index.tsx:290`](../src/app/(tabs)/index.tsx:290) `TodayOrderRow` → `OrderListCard` с `context="today"`, `today={day}`; строка `balance` уже есть в `groups.*` ([`today.ts:30`](../src/features/orders/today.ts:30)).
- «Календарь»: [`CalendarOrderRow`](../src/app/(tabs)/calendar.tsx:451) остаётся обёрткой (считает `balance` через [`useOrderBalance`](../src/features/orders/hooks.ts:1) — без изменений), но рендерит `OrderListCard` с `context="calendar"`.
- «Заказы»: [`OrderRow`](../src/app/(tabs)/orders.tsx:443) → `OrderListCard` с `context="orders"`.

### 3.2. Удаление дублей

После перевода удалить [`TodayOrderRow.tsx`](../src/features/orders/components/TodayOrderRow.tsx:1) и [`OrderListItem.tsx`](../src/features/orders/components/OrderListItem.tsx:1). Правок домена/схемы **нет** (§2, п. 6).

---

## 4. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Модель/рендер | [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts:1) | Не задаёт карточку; расширяется только если появится чистая функция подписи срока (можно обойтись логикой `describeDueDate`/`formatShortDate`, уже покрытой [`dates.test.ts`](../src/lib/__tests__/dates.test.ts:1)) |
| Регрессия | [`src/features/orders/__tests__/today.test.ts`](../src/features/orders/__tests__/today.test.ts:1) | Строки «Сегодня» продолжают строиться из готового `balance` (карточка не меняет источник) |
| Регрессия | [`src/features/orders/__tests__/ordersList.test.ts`](../src/features/orders/__tests__/ordersList.test.ts:1) | Перевод «Заказов» на общий компонент не меняет фильтры/ключи |

Правило проекта: экран/компонент не пересчитывает деньги; проверки домена остаются в [`domain/__tests__/balance.test.ts`](../src/domain/__tests__/balance.test.ts:1).

---

## 5. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

Миграционные тесты **не требуются** (схема не меняется, §2, п. 6). Порядок: сначала **визуальный гейт** (Правило 8), затем команды выше.

---

## 6. Критерии приёмки

- [ ] Существует **один** компонент [`OrderListCard`](../src/features/orders/components/OrderListCard.tsx:1); «Сегодня», «Календарь» и «Заказы» рендерят именно его.
- [ ] На «Сегодня» показывается **полная сумма «Итого»** (`balance.total`) наравне с «К оплате»/«Оплачено»/«Переплатой» (§2, п. 2).
- [ ] Внешний вид строки совпадает с каноном «Заказов»: клиент + `дата · статус · способ` + деньги; архивная пометка и «Без имени» сохранены.
- [ ] Деньги берутся **только** из готового `balance`; второй формулы остатка нет.
- [ ] `TodayOrderRow`/`OrderListItem` удалены; дублирующих стилей строки не осталось (§3.2).
- [ ] Компонент лежит в `src/features/orders` (не в `src/ui/`), UI — на runtime-теме, без прямых импортов `palette`.
- [ ] Домен, репозитории, ключи кэша и схема **не менялись**; миграций нет.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты `EDIT-6`…`EDIT-13` и этапов 1–6 остаются зелёными.
- [ ] Ручной прогон Android (Expo Go): один и тот же заказ выглядит одинаково на трёх экранах; на «Сегодня» видна полная сумма; суммы совпадают с карточкой заказа.

---

## 7. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Правка **заменяет** строку заказа из §6 `plans/STAGE-2-ORDERS.md` единым компонентом: прежние [`TodayOrderRow`](../src/features/orders/components/TodayOrderRow.tsx:1)/[`OrderListItem`](../src/features/orders/components/OrderListItem.tsx:1) — исторический след, их решения (готовый баланс, отсутствие роутера в презентации) **сохраняются** без переоткрытия.
- Задел [`EDIT-12`](EDIT-12-REVENUE-PROFIT-CHART.md:1)/[`EDIT-13`](EDIT-13-PIE-CHART.md:1) (общий источник данных) не затрагивается: карточка работает с уже прочитанным снимком заказов.

# Правка №14. Карточка заказа: компактность и порядок блоков

> Спецификация правки №14 реестра [UI-REVAMP](UI-REVAMP.md:33) (строка пакета №14, `EDIT-19`). Перестраивает карточку заказа ([`src/features/orders/components/OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:1), §6 `plans/STAGE-2-ORDERS.md`). **Зависит** от [EDIT-14](EDIT-14-ORDER-LIST-CARD.md:1) (карточка списка — другая, здесь карточка одного заказа). Ниже — границы, новый порядок блоков, решения (скрытие «Маржи» — §8) и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код: [`src/features/orders/components/OrderCard.tsx:189`](../src/features/orders/components/OrderCard.tsx:189) (разметка), [`OrderCard.tsx:321`](../src/features/orders/components/OrderCard.tsx:321) (блок «Состав»), [`OrderCard.tsx:358`](../src/features/orders/components/OrderCard.tsx:358) (деньги/скидка), [`OrderCard.tsx:378`](../src/features/orders/components/OrderCard.tsx:378) (блок «Маржа»), [`OrderCard.tsx:404`](../src/features/orders/components/OrderCard.tsx:404) (затраты заказа), [`OrderCard.tsx:423`](../src/features/orders/components/OrderCard.tsx:423) (блок «Платежи»), [`OrderCard.tsx:443`](../src/features/orders/components/OrderCard.tsx:443) (CTA), [`src/features/finance/components/OrderExpensesBlock.tsx:50`](../src/features/finance/components/OrderExpensesBlock.tsx:50) (затраты), [`src/features/orders/components/OrderContacts.tsx:44`](../src/features/orders/components/OrderContacts.tsx:44) (контакты), [`src/features/orders/orderCard.ts:108`](../src/features/orders/orderCard.ts:108) (`orderBalanceLines`), [`orderCard.ts:166`](../src/features/orders/orderCard.ts:166) (`orderMarginLines`), [`orderCard.ts:202`](../src/features/orders/orderCard.ts:202) (`itemMarginKopecks`), [`src/app/order/[id].tsx:287`](../src/app/order/[id].tsx:287) (шапка карточки).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go; только после подтверждения выполняются проверки (§5).

> **Не переоткрывает завершённые циклы.** Автомат статусов ([`orderCardActions`](../src/features/orders/orderCard.ts:65)), блок напоминаний (правка №6/EDIT-2), затраты заказа (этап 5, решения №21/№29) и их инвариант «затраты не меняют итог» **не переоткрываются**. Меняется **порядок и компактность** подачи, а не правила.

---

## 1. Границы и цель

**Сквозной сценарий.** Карточка заказа читается сверху вниз как **один сценарий**: кто клиент и как связаться → что заказано и сколько это стоит (состав, доставка, скидка, итог) → зачем (повод) → заметка → напоминания → дополнительные затраты → чистая прибыль → действия (выдать/добавить оплату/отменить). Лишние блоки, подсказки и дубли убраны; доставка и скидка — внутри «Состава заказа»; платежи раскрываются из строки «Оплачено».

**Новый порядок блоков (требование правки):**

1. **Клиент**: имя + статус + контакты (одним блоком, без ссылки «Открыть клиента» и отдельного блока «Связь с клиентом»).
2. **Состав заказа**: позиции; строка **«Доставка» + сумма** (свёрнута, разворот — адрес/окно); последней строкой — **Скидка**.
3. **Итого**.
4. **Повод**.
5. **Заметка**.
6. **Напоминания**.
7. **Дополнительные затраты заказа** (бывшее «Затраты заказа»; кнопка добавления встроена в блок).
8. **Чистая прибыль**.
9. **CTA**: «Выдать» / «Добавить оплату» / «Отменить».

**Убрать (требование правки):**

- «Открыть клиента» ([`OrderCard.tsx:207`](../src/features/orders/components/OrderCard.tsx:207)) и отдельный блок «Связь с клиентом» ([`OrderCard.tsx:284`](../src/features/orders/components/OrderCard.tsx:284)) — контакты встраиваются в блок клиента;
- дубль себестоимости и блок «Снимок себестоимости заказа» (если рисуется) — оставить один источник;
- подсказки у прибыли и затрат ([`ORDER_EXPENSES_NOTE`](../src/features/finance/financeView.ts:1), [`ORDER_PROFIT_NOTE`](../src/features/finance/financeView.ts:1)) — убрать;
- отдельный блок «Платежи» ([`OrderCard.tsx:423`](../src/features/orders/components/OrderCard.tsx:423)) — раскрывать по клику на строку «Оплачено» в «Итого»;
- отдельная кнопка добавления затрат ([`OrderExpensesBlock.tsx:179`](../src/features/finance/components/OrderExpensesBlock.tsx:179)) — интегрировать в блок.

**Переименования:**

- «Затраты заказа» → «Дополнительные затраты заказа» ([`OrderExpensesBlock.tsx:126`](../src/features/finance/components/OrderExpensesBlock.tsx:126));
- «Состав» → «Состав заказа» ([`OrderCard.tsx:322`](../src/features/orders/components/OrderCard.tsx:322)).

**Разделения/переносы:**

- строку «Себестоимость и маржа» изделия ([`OrderCard.tsx:338`](../src/features/orders/components/OrderCard.tsx:338)) **разделить на две** строки;
- доставку ([`OrderCard.tsx:296`](../src/features/orders/components/OrderCard.tsx:296)) свернуть в одну строку и перенести в «Состав заказа»;
- скидку ([`OrderCard.tsx:365`](../src/features/orders/components/OrderCard.tsx:365)) — в «Состав заказа» последней строкой.

**Вне объёма (out of scope):**

- расчёт баланса/маржи ([`calculateOrderBalance()`](../src/domain/balance.ts:90), [`orderMargin()`](../src/domain/margin.ts:126)) — **не меняются**;
- блок напоминаний и его правила ([`orderReminderView()`](../src/features/orders/orderCard.ts:1)) — сохраняются;
- домен затрат ([`orderExpensesModel()`](../src/features/finance/orderExpenses.ts:101)) — сохраняется;
- иконка «Редактировать» в шапке — [EDIT-18](EDIT-18-NAV-HEADERS.md:1);
- схема/миграция — не входит.

---

## 2. Ключевые решения и обоснования

1. **Порядок отражает путь кондитера.** Сначала «кто и как связаться», потом «что и за сколько», потом «зачем и заметки», затем внутренние деньги (затраты, прибыль), в конце — действия. Это требование правки; технически достигается перестановкой существующих `View styles.block` ([`OrderCard.tsx:189`](../src/features/orders/components/OrderCard.tsx:189)).

2. **«Итого» становится якорем, а платежи — раскрытием.** Отдельная карточка «Платежи» ([`OrderCard.tsx:423`](../src/features/orders/components/OrderCard.tsx:423)) убирается; строка «Оплачено» в «Итого» становится кнопкой-раскрытием списка платежей (состояние `useState<boolean>` в карточке). Правила баланса/превью ([`orderBalanceLines()`](../src/features/orders/orderCard.ts:108), [`previewPaymentBalance()`](../src/features/orders/orderCard.ts:236)) **не меняются** — меняется только видимость строк `order.payments` ([`OrderPaymentView`](../src/data/repositories/shared.ts:100)).

3. **Контакты встраиваются в блок клиента.** [`OrderContacts`](../src/features/orders/components/OrderContacts.tsx:44) рендерится **внутри** шапки, а не отдельным блоком; заголовок «Связь с клиентом» ([`OrderCard.tsx:284`](../src/features/orders/components/OrderCard.tsx:284)) убирается. Ссылка на карточку клиента («Открыть клиента ›») убирается → `onOpenClient` остаётся для других точек входа (не удаляем проп, но не используем в шапке; см. §9).

4. **Доставка — одна строка в «Составе заказа».** Свёрнутая строка «Доставка» + [`MoneyText`](../src/ui/MoneyText.tsx:1)(`delivery.cost`); разворот (по тапу) показывает адрес и окно ([`order.delivery`](../src/data/repositories/shared.ts:111)). Обоснование: доставка — строка стоимости заказа, её место в составе рядом со скидкой, а не отдельный блок.

5. **Скидка — последняя строка «Состава заказа».** Переносится из блока денег ([`OrderCard.tsx:365`](../src/features/orders/components/OrderCard.tsx:365)); значение — `-order.discount`, как сейчас.

6. **«Себестоимость и маржа» изделия делятся на две строки.** Сейчас одна строка `${lineCost} · Маржа ${margin}` ([`OrderCard.tsx:338`](../src/features/orders/components/OrderCard.tsx:338)) — разделить на «Себестоимость» и «Маржа» отдельными строками; источник прежний — [`itemMarginKopecks()`](../src/features/orders/orderCard.ts:202).

7. **Блок «Маржа» прячется, но не удаляется (решение §8).** См. §8, п. 1.

8. **Затраты — встроенная кнопка.** [`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:50) уже содержит кнопку добавления ([`OrderExpensesBlock.tsx:179`](../src/features/finance/components/OrderExpensesBlock.tsx:179)); «интегрировать» означает: заголовок блока «Дополнительные затраты заказа», кнопка — часть блока (не отдельная секция), подсказки [`ORDER_EXPENSES_NOTE`](../src/features/finance/financeView.ts:1)/[`ORDER_PROFIT_NOTE`](../src/features/finance/financeView.ts:1) убираются.

9. **Домен и данные не трогаются** → **миграции нет**. UI на runtime-теме EDIT-8.

---

## 3. Изменения UI

1. **Шапка карточки** ([`OrderCard.tsx:192`](../src/features/orders/components/OrderCard.tsx:192)): имя клиента (без ссылки-подсказки), [`StatusBadge`](../src/ui/StatusBadge.tsx:1), затем [`OrderContacts`](../src/features/orders/components/OrderContacts.tsx:44) внутри того же блока. Иконка «Редактировать» — в шапку **экрана** ([EDIT-18](EDIT-18-NAV-HEADERS.md:1)), не в карточке.
2. **Состав заказа** ([`OrderCard.tsx:321`](../src/features/orders/components/OrderCard.tsx:321)): заголовок «Состав заказа»; позиции (каждая — с раздельными строками «Себестоимость»/«Маржа»); затем строка «Доставка» (сворачиваемая, только при `fulfillment === 'delivery'`); последняя — «Скидка» (при `discount > 0`).
3. **Итого** ([`OrderCard.tsx:358`](../src/features/orders/components/OrderCard.tsx:358)): строки [`orderBalanceLines()`](../src/features/orders/orderCard.ts:108) — «Итого», «Оплачено» (кликабельна → раскрывает платежи), «Остаток к оплате»/«Переплата». Раскрытый список платежей — как раньше в блоке «Платежи» (способ/дата/сумма, [`OrderCard.tsx:428`](../src/features/orders/components/OrderCard.tsx:428)).
4. **Повод → Заметка → Напоминания** — без изменений в правилах, только порядок.
5. **Дополнительные затраты заказа** ([`OrderExpensesBlock`](../src/features/finance/components/OrderExpensesBlock.tsx:50)): заголовок переименован; подсказки убраны; строки и [`orderExpenseLines()`](../src/features/finance/financeView.ts:1) сохраняются.
6. **Чистая прибыль**: строки прибыли (модель этапа 5) — без подсказок.
7. **CTA** ([`OrderCard.tsx:443`](../src/features/orders/components/OrderCard.tsx:443)): набор по [`orderCardActions()`](../src/features/orders/orderCard.ts:65) **не меняется** — «Выдать»/«Добавить оплату»/«Отменить»; кнопка «Редактировать» отсюда **убирается** (переехала в шапку, EDIT-18).

---

## 4. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Модель | [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts:1) | `orderBalanceLines`/`orderMarginLines`/`itemMarginKopecks`/`orderCardActions` **не изменились**; модель помнит, что раскрытие платежей — UI-состояние, а не новая формула |
| Регрессия | [`src/features/finance/__tests__/orderExpenses.test.ts`](../src/features/finance/__tests__/orderExpenses.test.ts:1) | Модель затрат не изменилась (переименование заголовка — не правило данных) |

Правила денег/статусов не меняются — новые доменные тесты не требуются; разметка — визуальный гейт.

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

- [ ] Порядок блоков совпадает с §1: клиент+статус+контакты → состав заказа → итого → повод → заметка → напоминания → дополнительные затраты → чистая прибыль → CTA.
- [ ] Убраны: «Открыть клиента», отдельный блок «Связь с клиентом», дубль себестоимости/«Снимок себестоимости», подсказки у прибыли и затрат, отдельный блок «Платежи», отдельная кнопка добавления затрат.
- [ ] Платежи раскрываются по клику на строку «Оплачено»; сумма/превью считаются прежними доменными функциями.
- [ ] Доставка — одна строка в «Составе заказа» (разворот: адрес/окно); скидка — последняя строка состава.
- [ ] Строка изделия разделена на «Себестоимость» и «Маржа».
- [ ] Заголовки «Состав заказа», «Дополнительные затраты заказа» применены.
- [ ] Блок «Маржа» **скрыт** (не удалён) способом из §8, п. 1.
- [ ] CTA без «Редактировать» (кнопка в шапке — EDIT-18); набор статусных действий не изменился.
- [ ] Домен/данные/схема не менялись; UI на runtime-теме.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты EDIT-6…EDIT-14 зелёные.
- [ ] Ручной прогон Android (Expo Go): карточка читается сверху вниз; платежи раскрываются; доставка/скидка в составе; блок «Маржа» не виден.

---

## 7. Точки решения (архитектор)

1. **Способ скрытия блока «Маржа» — ПРИНЯТО: флаг видимости по умолчанию `false`, рендер сохранён.** Варианты: (A) удалить блок и модель [`orderMarginLines()`](../src/features/orders/orderCard.ts:166); (B) спрятать за константой `SHOW_ORDER_MARGIN_BLOCK = false` у компонента; (C) перенести под раскрываемую секцию «Подробности». **Решение: B.** Обоснование: блок «Маржа по изделиям» — валидная информация (решения №21/№29), которая пока не нужна на экране; удаление (A) потеряет модель и тесты, перенос (C) добавит новый паттерн раскрытия. Флаг (B) минимален: блок не рендерится при `false`, модель [`orderMarginLines()`](../src/features/orders/orderCard.ts:166) и её тесты **сохраняются**, включение обратно — одна строка. Константу объявить в [`OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:1) с комментарием-пометкой (правило «не удалять выполненные пункты»).
2. **Куда переносить платежи** — ПРИНЯТО: раскрытие из строки «Оплачено» (§2, п. 2). Альтернатива (оставить карточку ниже) отклонена: требование правки.
3. **Судьба `onOpenClient`** — ПРИНЯТО: проп сохранить (обратная совместимость [`order/[id].tsx:362`](../src/app/order/[id].tsx:362)), но в шапке не использовать. Если ревью потребует убрать — отдельная правка.

---

## 8. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Блок «Платежи» ([`OrderCard.tsx:423`](../src/features/orders/components/OrderCard.tsx:423)) и полноширинная «Редактировать» ([`OrderCard.tsx:455`](../src/features/orders/components/OrderCard.tsx:455)) **пересматриваются**: платежи — раскрытием, редактирование — иконкой в шапке (EDIT-18). Отметки `STAGE-2-ORDERS` §6 остаются историческим следом.
- Блок «Маржа» ([`OrderCard.tsx:378`](../src/features/orders/components/OrderCard.tsx:378)) **не удаляется** — скрывается флагом (§7, п. 1): решения №21/№29 и их тесты сохраняются.
- Инвариант затрат («затраты не меняют итог», решения №21/№29) **сохраняется**: меняются только заголовок и подсказки.

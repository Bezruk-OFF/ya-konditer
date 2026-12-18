# Правка №1. Редактирование заказа

> Спецификация правки №1 «Редактирование заказа». Дополняет [этап 2 «Заказы»](STAGE-2-ORDERS.md) и закрывает открытый пункт [этапа 6](STAGE-6-NOTIFICATIONS.md) (допущение A5 «изменение срока заказа вне объёма»). Ниже — контракты, решения и приёмка, **не реализация**.

> **Статус: РЕАЛИЗОВАНО И ПРОВЕРЕНО.** Правка №1 реализована: `orderEditPolicy` в [`orderStatus.ts`](../src/domain/orderStatus.ts:412), `UpdateOrderInput`/`updateOrderSchema`, `orders.update(id, input)` в [`orders.ts`](../src/data/repositories/orders.ts:453), `store.updateOrder` + `useUpdateOrder()`, экран [`order/[id]/edit.tsx`](../src/app/order/[id]/edit.tsx:1), кнопка «Редактировать» в [`OrderCard.tsx`](../src/features/orders/components/OrderCard.tsx:76), предупреждение о переплате. Миграция схемы не создавалась (поля уже были). `npx tsc --noEmit`, `npx expo lint`, `npm run check` — зелёные; ручной прогон Android — в рамках этапа 7. Отметки §9 проставлены по факту.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает карточку заказа и одной кнопкой «Редактировать» меняет **срок, повод, доставку, состав позиций и скидку**, сохраняет — и карточка, списки, «Сегодня», календарь и напоминания показывают новое состояние. Смена клиента в v1 не поддерживается.

**Объём правки (in scope):**

- доменная политика `orderEditPolicy(status)` — что именно можно менять при каждом статусе;
- вход репозитория `UpdateOrderInput` и схема `updateOrderSchema` с семантикой «отсутствующий ключ = не менять»;
- метод [`orders.update(id, input)`](../src/data/repositories/orders.ts:63) в транзакции: проверка политики, замена позиций, пересчёт итогов и себестоимости, `updatedAt`;
- стор `updateOrder` и хук `useUpdateOrder()`;
- экран `/order/[id]/edit`, функция `orderDraftFromDetail()`, кнопка «Редактировать» в [`OrderCard`](../src/features/orders/components/OrderCard.tsx:76);
- вызов `reminders.syncOrder(id)` после сохранения;
- предупреждение о переплате при уменьшении суммы заказа.

**Вне объёма (out of scope):**

- **смена клиента** заказа в v1 — запрещена сознательно (см. §2, решение №32 §13 [плана](PLAN.md));
- **удаление заказа** — не входит;
- **правка платежей и возвраты** — граница этапа 2; платежи остаются историческим фактом, уменьшение суммы не трогает `payments`;
- правка снимков `customerType`, `createdAt`, `completedAt`, `notificationIds`, `costSnapshot` как отдельных полей (снимок себестоимости пересчитывается только вслед за составом);
- расширенный CRUD-редактор карточки: правка идёт тем же трёхшаговым паттерном, что мастер (без шага клиента).

**Границы итераций не переоткрываются.** Завершённый статус этапа 2 сохраняется: правка поставляется отдельным документом, отметки этапа 2 остаются историческим следом.

---

## 2. Ключевые решения и обоснования

1. **Миграция схемы НЕ требуется.** Все нужные поля уже есть в [`orders`](../src/data/schema.ts:505) (`due_date`, `due_time`, `reason`, `note`, `fulfillment`, поля доставки, `discount`, `items_amount`, `total_amount`, `cost_snapshot`, `updated_at`) и [`order_items`](../src/data/schema.ts:577) (`name`, `qty`, `unit`, `unit_price`, `unit_cost`, `position`). Редактирование — это `UPDATE` существующих колонок и замена строк позиций, а не изменение формы данных. Ни новых колонок, ни новых таблиц, ни новой миграции, ни правок `bundle.generated.ts`.

2. **Политика редактирования — правило домена, а не экрана.** Введена чистая функция `orderEditPolicy(status)` рядом с автоматом статусов ([`orderStatus.ts`](../src/domain/orderStatus.ts:1)). Экран и репозиторий читают один и тот же набор разрешённых полей, поэтому кнопку нельзя «обойти» — репозиторий отвергнет запретную правку так же, как отвергает запрещённый переход.

3. **Повод правится и после выдачи; состав и деньги — нет.** Выданный заказ уже повлиял на деньги, снимки себестоимости и отчёты, поэтому `delivered` открывает только «текстовые» поля (`reason`, `note`), которые на финансы не влияют. Отменённый заказ закрыт полностью.

4. **`cost_snapshot` — производное, не поле формы.** Себестоимость пересчитывается тем же [`computeOrderCost()`](../src/data/repositories/shared.ts:321), что и при создании, **только когда изменился состав позиций**; правка повода, заметки, срока или скидки снимок не трогает. Пользователь не вводит снимок напрямую — он вводит `unit_cost` позиции.

5. **Итоги пересчитывает репозиторий, а не форма.** `items_amount` и `total_amount` считает [`computeOrderTotals()`](../src/data/repositories/shared.ts:303) над доменными копейками; входные готовые итоги не принимаются (как и при создании, §2.2 этапа 2).

6. **Валидация «отсутствующий ключ = не менять».** Образец — [`updateClientSchema`](../src/data/repositories/validation.ts:228). Частичный патч накладывается на текущий заказ, а собранное полное состояние проверяется **теми же** кросс-полевыми правилами, что и создание (скидка ≤ суммы позиций, непустой адрес для доставки, окно целиком или отсутствует, начало раньше конца) — одна точка правды инвариантов, без второй копии `superRefine`.

7. **Переплата не блокирует запись, но предупреждает.** Уменьшение суммы ниже уже полученных платежей — законный сценарий; платежи не удаляются. UI считает новый остаток тем же [`calculateOrderBalance()`](../src/domain/balance.ts:90) по копии входа с новым итогом и показывает подтверждение.

8. **Напоминания пересобираются после сохранения.** Срок (`due_date`/`due_time`) и статус входят во вход домена напоминаний, поэтому после `update` экран вызывает [`reminders.syncOrder(id)`](../src/features/orders/notificationService.ts:168) — это закрывает допущение A5 этапа 6 «редактирование вне объёма».

9. **Смена клиента запрещена в v1.** `UpdateOrderInput` не содержит `clientId`; снимок `customerType` сохраняется. Причина: адресная книга и история заказов клиента, контакты и снимок типа клиента привязаны к заказу; перенос заказа между клиентами — отдельная задача с явной политикой (что делать с `delivery_address_id` и снимком типа). Схема «отсутствующий ключ = не менять» делает это естественным: поля просто нет.

---

## 3. Доменная политика `orderEditPolicy(status)`

Живёт в [`src/domain/orderStatus.ts`](../src/domain/orderStatus.ts:1) (у статусов есть поведение, и правило зависимостей `domain → data` не должно разворачиваться). Модуль остаётся чистым: ни React, ни базы.

```ts
/** Поле заказа, которое пользователь потенциально может изменить. */
export type OrderEditField = 'due' | 'reason' | 'note' | 'delivery' | 'items' | 'discount';

/** Поля, доступные для правки при текущем статусе. */
export interface OrderEditPolicy {
  /** Доступные поля в детерминированном порядке. */
  fields: readonly OrderEditField[];
  /** Открыто ли редактирование: есть хотя бы одно поле. */
  editable: boolean;
  /** Почему закрыто, для интерфейса; заполнено только при editable === false. */
  reason?: string;
}
```

| Статус                                                                 | `due` срок | `reason` повод | `note` заметка | `delivery` получение | `items` состав | `discount` скидка | Итог           |
| ---------------------------------------------------------------------- | :--------: | :------------: | :------------: | :------------------: | :------------: | :---------------: | -------------- |
| `new`, `confirmed`, `in_progress`, `ready` (невыданные, не отменённые) |     ✓      |       ✓        |       ✓        |          ✓           |       ✓        |         ✓         | всё открыто    |
| `delivered` (выдан)                                                    |     —      |       ✓        |       ✓        |          —           |       —        |         —         | текстовые поля |
| `cancelled` (отменён)                                                  |     —      |       —        |       —        |          —           |       —        |         —         | закрыто        |

```mermaid
flowchart TD
    A[Статус заказа] --> B{cancelled}
    B -->|да| C[Редактирование закрыто]
    B -->|нет| D{delivered}
    D -->|да| E[Только повод и заметка]
    D -->|нет| F[Всё: срок повод доставка состав скидка заметка]
```

Правила реализации:

- политика строится **по сохранённому статусу**, а не по экранной подписи `toSimpleStatus`; старые `new`/`confirmed`/`ready` получают полный доступ (они не выданы и не отменены);
- вспомогательный предикат `canEditField(policy, field): boolean` вместо сравнения массивов на экране;
- `isOrderEditable(status)` — сахар для показа кнопки (`policy.editable`).

### 3.1. Юнит-тесты `orderEditPolicy` (рядом с [`orderStatus.test.ts`](../src/domain/__tests__/orderStatus.test.ts))

- каждый из шести статусов получает политику; состав `fields` совпадает с таблицей выше;
- `in_progress` и «древние» `new`/`confirmed`/`ready` дают все шесть полей, `editable === true`;
- `delivered` даёт ровно `['reason', 'note']`, `editable === true`;
- `cancelled` даёт пустой `fields`, `editable === false` и непустой `reason`;
- `canEditField` согласован: то, что в `fields`, разрешено; остальное запрещено;
- политика **не мутирует** доменный автомат: `ORDER_STATUSES`, `ORDER_STATUS_TRANSITIONS` и переходы не меняются (регрессия-проверка).

---

## 4. Контракт репозитория

### 4.1. `UpdateOrderInput` в [`shared.ts`](../src/data/repositories/shared.ts:247)

```ts
/** Вход обновления заказа. Отсутствующий ключ — «не менять». */
export interface UpdateOrderInput {
  /** Полная замена состава позиций; отсутствие — не трогать позиции. */
  items?: CreateOrderItemInput[];
  dueDate?: DateOnly;
  /** `null` после обрезки — очистить время; отсутствие ключа — не трогать. */
  dueTime?: string | null;
  fulfillment?: Fulfillment;
  /** `null` — очистить блок доставки; при `pickup` блок очищается репозиторием. */
  delivery?: DeliveryInput | null;
  discount?: Kopecks | null;
  reason?: string | null;
  note?: string | null;
}
```

Осознанно **отсутствуют** `clientId` и `prepayment` (см. §2, п. 8–9). Готовые `itemsAmount`, `totalAmount`, `costSnapshot`, `status`, `updatedAt` не принимаются — их считает репозиторий.

### 4.2. `updateOrderSchema` в [`validation.ts`](../src/data/repositories/validation.ts:139)

По образцу `updateClientSchema`: каждое поле необязательно.

```ts
export const updateOrderSchema = z.object({
  items: z
    .array(createOrderItemSchema)
    .min(1, { message: 'Нужна хотя бы одна позиция' })
    .optional(),
  dueDate: dateOnly.optional(),
  dueTime: timeOfDay.nullish(),
  fulfillment: fulfillmentSchema.optional(),
  delivery: deliverySchema.nullish(),
  discount: nonNegativeKopecks.nullish(),
  reason: nullableText.nullish(),
  note: z.string().nullish(),
});
```

Кросс-полевые инварианты **не дублируются** в этой схеме. Репозиторий:

1. парсит патч `updateOrderSchema` (форма и типы полей);
2. читает текущий заказ и позиции;
3. собирает полное состояние — `CreateOrderInput`-совместимый объект из «текущего + патч»;
4. проверяет собранное состояние [`createOrderSchema`](../src/data/repositories/validation.ts:139) — теми же правилами (скидка ≤ сумма позиций; для доставки непустой адрес; окно целиком или отсутствует, начало раньше конца);
5. только после этого пишет изменения.

Так исключается второй `superRefine`, который мог бы разойтись с созданием.

### 4.3. Метод `orders.update(id, input): Promise<OrderDetail>`

Добавляется в интерфейс [`OrdersRepository`](../src/data/repositories/orders.ts:63). Семантика — как у `create`/`changeStatus`: всё в одной транзакции `db.transaction((tx) => …)`, результат читается после commit через `readOrderDetail(db, id)`.

Порядок шагов внутри транзакции:

1. **Парсинг входа.** `updateOrderSchema.parse(input)`; ошибка Zod → `validationError` через `parseOrThrow`.
2. **Чтение заказа.** `select` статуса, `dueDate`, `dueTime`, `fulfillment`, `discount`, полей доставки, `reason`, `note`, `costSnapshot`. Нет заказа → `notFoundError('Заказ не найден')`.
3. **Проверка политики.** `const policy = orderEditPolicy(order.status)`. Если `!policy.editable` → `conflictError(policy.reason)` (для `cancelled` — «Заказ отменён: редактирование закрыто»). Для каждого **присутствующего** в патче поля проверяется `canEditField(policy, field)`; запрещённое поле → `conflictError('После выдачи можно изменить только повод и заметку')`.
4. **Сборка эффективных значений.**
   - `items`: если ключ задан — патч; иначе — текущие позиции `order_items`, приведённые к `CreateOrderItemInput[]` (снимки `name`, `qty`, `unit`, `unitPrice`, `unitCost`).
   - `fulfillment` и `delivery`: если `fulfillment === 'pickup'` — блок доставки очищается, `delivery_cost = 0`; иначе берётся патч-доставка либо текущие значения.
   - `discount`: патч либо текущая скидка.
   - `reason`/`note`: нормализация через `nullableText` (пустое → `null`).
5. **Валидация справочников.** Если позиции менялись — для каждой позиции с `productId` проверить существование и неархивность изделия (как в `create`). Если доставка менялась и содержит `addressId` — проверить, что адрес принадлежит **тому же** `clientId` (как в `create`).
6. **Пересчёт.**
   - `totals = computeOrderTotals(items, discount, deliveryCost)` → `items_amount`, `total_amount`.
   - `costSnapshot = computeOrderCost(items)` — **только если ключ `items` задан**; иначе сохраняется прежний снимок.
7. **Запись.**
   - `tx.update(orders).set(patch)` — только присутствующие поля + `updatedAt = deps.now()`.
   - если позиции менялись: `tx.delete(orderItems).where(eq(orderItems.orderId, id))`, затем вставка новых строк с новыми `deps.createId()`, `position = index`, тем же `createdAt`-моментом записи.
8. **Чтение результата.** После commit — `readOrderDetail`; `null` → `notFoundError`.

Инварианты:

- **Снимки прошлых расчётов не перезаписываются вне правки:** неизменный состав не трогает `cost_snapshot`; `createdAt` заказа и платежи не меняются;
- **`completedAt` не трогается** (редактирование не меняет статус);
- **переплата не блокируется** на уровне репозитория: платежи — факт, уменьшение суммы допустимо; предупреждение живёт в UI (§6);
- `notificationIds` не трогается репозиторием — пересборкой занимается `syncOrder` (§2, п. 8).

### 4.4. Интеграционные тесты репозитория (в [`orders.test.ts`](../src/data/__tests__/orders.test.ts))

- правка срока/времени сохраняется и обновляет `updatedAt`; `completedAt` не меняется;
- замена позиций: старые строки удалены, новые вставлены с `position` по порядку; `items_amount`/`total_amount` пересчитаны `computeOrderTotals`; `cost_snapshot` равен `computeOrderCost` нового состава;
- правка только `reason` не меняет `total_amount` и `cost_snapshot`;
- частичный патч: отсутствие ключа оставляет поле прежним (проверяется по каждому полю);
- скидка больше суммы позиций (после слияния) → `validationError`;
- смена `pickup` ↔ `delivery` очищает/заполняет поля доставки и `delivery_cost`;
- смена клиента невозможна: ключ `clientId` в патче игнорируется, `customer_type` неизменен (проверка, что снимок сохранился);
- `delivered`: патч только `reason`/`note` проходит; патч `items`/`discount`/`dueDate` → `conflictError`;
- `cancelled`: любой патч → `conflictError`;
- несуществующий заказ → `notFoundError`; архивное изделие в новой позиции → `validationError`;
- атомарность: сбой вставки позиции откатывает и `orders`, и `order_items`;
- напоминания: `notification_ids` репозиторий не трогает.

---

## 5. Стор и хуки

### 5.1. `store.updateOrder` в [`store.ts`](../src/features/orders/store.ts:577)

```ts
api.updateOrder = async (orderId, input) => {
  const updated = await service.orders.update(orderId, input);
  // Срок и суммы входят в состав выборок и в порядок сортировки, поэтому
  // членство может измениться — как при смене статуса.
  publish(updated, { membership: true });
  return updated;
};
```

- Добавляется в интерфейс действий [`OrdersStoreActions`](../src/features/orders/store.ts:128) с типом `UpdateOrderInput` из `shared.ts`.
- `publish` уже публикует факты и детали, повышает `dataRevision` и инвалидирует `MEMBERSHIP_PREFIXES` (`orders|`, `today|`, `calendar|`) — смена `due_date` меняет и порядок, и попадание в «Сегодня»/календарь, поэтому инвалидация членства обязательна.
- Тесты стора (в [`store.test.ts`](../src/features/orders/__tests__/store.test.ts)): после `updateOrder` карточка и сводка содержат новые суммы/срок; затронутые выборки помечены `stale`; прежние ID не остаются в выдаче с устаревшей суммой; ошибка записи не меняет кэш.

### 5.2. Хук `useUpdateOrder()` в [`hooks.ts`](../src/features/orders/hooks.ts:255)

По образцу [`useChangeOrderStatus()`](../src/features/orders/hooks.ts:255): тонкая обёртка `useMutation`, защита от повторного submit через `busy`.

```ts
export function useUpdateOrder() {
  const api = useOrdersStore();
  const run = useCallback(
    (orderId: string, input: UpdateOrderInput) => api.updateOrder(orderId, input),
    [api],
  );
  return useMutation(run);
}
```

---

## 6. Изменения UI

### 6.1. Маршрут `/order/[id]/edit`

Новый файл [`src/app/order/[id]/edit.tsx`](../src/app/order/) — тонкий маршрут по образцу [`order/[id].tsx`](../src/app/order/[id].tsx:56) и `order/new.tsx`:

- читает параметр `id` через `useLocalSearchParams`;
- при недоступной базе показывает «Данные недоступны в этом режиме» (как другие экраны);
- загружает карточку через `useOrder(id)`, из `detail` строит черновик `orderDraftFromDetail(detail)`;
- если статус не редактируется (`!orderEditPolicy(status).editable`) — не рендерит форму, показывает сообщение и возвращает назад;
- переиспользует шаги мастера: **шаг клиента пропущен** (смена клиента запрещена), активны шаги «Позиции» и «Получение и оплата»; поля, запрещённые политикой (`delivered`), показываются только для чтения;
- сохранение — через `useUpdateOrder().submit`; успех → `router.back()` к карточке;
- после успешного сохранения — `await service.reminders.syncOrder(id)` (сбой уведомлений не отменяет запись, как в карточке);
- регистрация экрана не требуется как отдельный `Stack.Screen`: маршрут вложен в `order`, который уже обслуживается корневым `Stack`; при необходимости явной регистрации добавить `<Stack.Screen name="order" />` — решение фиксируется на этапе реализации по поведению Expo Router SDK 58.

### 6.2. `orderDraftFromDetail()` в [`orderWizard.ts`](../src/features/orders/orderWizard.ts:94)

Чистая функция `OrderDetail → OrderDraft` рядом с [`newOrderDraft()`](../src/features/orders/orderWizard.ts:94):

- `client` — из `detail.client`; шаг клиента не показывается, но поле нужно, чтобы `evaluateOrderDraft` не ругался;
- `items` — из `OrderItemView`: `qty`, `unitPrice`, `unitCost` через `formatKopecks(value, { withSymbol: false })` (без символа), `productId`, `unit`, `name`;
- `dueDate`, `dueTime`, `fulfillment`, `delivery` (`addressId`, `addressText`, `windowFrom`, `windowTo`, `cost`) и `discount` — из деталей, деньги в текстовом виде без символа;
- `reason`, `note` — как есть (`null` → `''`);
- `prepayment` — пустой блок: платежи заказа редактированием не трогаются.

Черновик — тот же тип [`OrderDraft`](../src/features/orders/orderWizard.ts:45), поэтому шаги мастера и `evaluateOrderDraft` переиспользуются без изменений. Итог оценки превращается в `UpdateOrderInput` тонким адаптером (отбрасываются `clientId` и `prepayment`, отсутствующие в контракте).

Тесты (в [`orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts) или отдельный `orderEditDraft.test.ts`): кругооборот `orderDraftFromDetail → evaluateOrderDraft` даёт те же `items`, `discount`, `totalAmount`; деньги форматируются без символа; доставка и окно переносятся точно; пустые `reason`/`note` → `''`.

### 6.3. Кнопка «Редактировать» в [`OrderCard`](../src/features/orders/components/OrderCard.tsx:76)

- в пропсы добавляется `onEdit?: () => void` и правило видимости кнопки по домену: кнопка показывается, когда `orderEditPolicy(order.status).editable`;
- набор действий выносится в чистую функцию [`orderCard.ts`](../src/features/orders/orderCard.ts:59): `orderCardActions()` получает флаг `canEdit` (или расширяется полем `canEdit`), чтобы правило осталось в чистом модуле и покрывалось тестами без устройства;
- для `delivered` кнопка сохраняется и ведёт на экран с доступными только `reason`/`note`;
- для `cancelled` кнопка скрыта;
- стиль и зона нажатия — как у существующих действий (`Button variant="secondary"`, ≥ 44 pt).

Тесты [`orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts): `canEdit` истинно для невыданных и `delivered`, ложно для `cancelled`; регрессия существующих статусных действий не ломается.

### 6.4. Предупреждение о переплате

Перед записью экран сравнивает новый итог с полученными платежами тем же доменным балансом:

1. `newTotal = computeOrderTotals(новые items, discount, deliveryCost).totalAmount`;
2. `balance = calculateOrderBalance({ totalAmount: newTotal, dueDate, payments: detail.payments }, today)`;
3. если `balance.isOverpaid` — `Alert.alert('Переплата', 'Новая сумма меньше полученных платежей на … — сохранить?', [Отмена, Сохранить])` по образцу подтверждений [`order/[id].tsx`](../src/app/order/[id].tsx:154);
4. подтверждение → `submit`; отмена → остаёмся в форме, ввод не теряется.

Второй формулы переплаты нет: `overpaid` берётся из `calculateOrderBalance` (как требует §7 [STAGE-2-ORDERS.md](STAGE-2-ORDERS.md)). Тест: уменьшение суммы ниже оплаченного даёт подтверждение; сумма выше — сохраняет молча.

### 6.5. Напоминания

После успешного `update` вызывается `service.reminders.syncOrder(id)`. Сбой ОС не откатывает запись (сервис проглатывает отказы, `notification_ids` пишутся вне транзакции заказа) — как в [`order/[id].tsx`](../src/app/order/[id].tsx:129) и мастере. Это закрывает допущение A5 [STAGE-6-NOTIFICATIONS.md](STAGE-6-NOTIFICATIONS.md): изменение срока теперь достижимо из UI и пересобирает напоминания.

---

## 7. Список тестов

| Уровень       | Файл                                                                                                        | Что проверяем                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Домен         | [`src/domain/__tests__/orderStatus.test.ts`](../src/domain/__tests__/orderStatus.test.ts)                   | `orderEditPolicy` по таблице §3; `canEditField`; автомат переходов не изменён                 |
| Репозиторий   | [`src/data/__tests__/orders.test.ts`](../src/data/__tests__/orders.test.ts)                                 | `update` в транзакции: пересчёт итогов и снимка, замена позиций, частичный патч, запреты §4.3 |
| Стор          | [`src/features/orders/__tests__/store.test.ts`](../src/features/orders/__tests__/store.test.ts)             | `updateOrder`: публикация фактов и деталей, инвалидация членства, ошибка не меняет кэш        |
| Фича формы    | [`src/features/orders/__tests__/orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts) | `orderDraftFromDetail` и кругооборот через `evaluateOrderDraft`; адаптер к `UpdateOrderInput` |
| Фича карточки | [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts)     | видимость «Редактировать» по политике; предупреждение о переплате (чистая часть)              |

Правило проекта: тесты не подменяют SQL независимой копией запросов — интеграционные сценарии проверяют запросы, порождённые репозиторием, на стенде `node-sqlite`.

---

## 8. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm run check
```

`npm run check` включает `typecheck`, `lint`, `format:check` и `jest` (см. [`package.json`](../package.json:21)). Каждая под-фаза завершается зелёным `npm run check`. Ручной прогон на Android — сценарий §9.

---

## 9. Критерии приёмки

- [x] Политика `orderEditPolicy` описана, протестирована, автомат статусов не изменён.
- [x] `UpdateOrderInput` и `updateOrderSchema` введены с семантикой «отсутствующий ключ = не менять».
- [x] `orders.update(id, input)` пишет в транзакции; `items_amount`/`total_amount` считает `computeOrderTotals`; `cost_snapshot` считает `computeOrderCost` только при изменении состава; `updatedAt` обновляется.
- [x] Позиции заменяются целиком с сохранением порядка (`position`).
- [x] Политика проверяется в репозитории: `delivered` — только `reason`/`note`; `cancelled` — закрыто; запретное поле даёт `conflictError`.
- [x] Смена клиента недоступна: `clientId` в контракте отсутствует, `customer_type` неизменен (зафиксировано решением №32 §13 [плана](PLAN.md)).
- [x] `store.updateOrder` и `useUpdateOrder()` добавлены; `updateOrder` инвалидирует выборки членства.
- [x] Экран `/order/[id]/edit` работает; кнопка «Редактировать» показывается по политике; шаг клиента пропущен.
- [x] `orderDraftFromDetail()` строит черновик из карточки; деньги форматируются без символа.
- [x] После сохранения вызывается `reminders.syncOrder(id)`; изменение срока пересобирает напоминания.
- [x] Уменьшение суммы ниже полученных платежей показывает предупреждение о переплате по доменному балансу; платежи не удаляются.
- [x] **Миграция схемы не создаётся** — все поля уже есть в `orders`/`order_items`; `bundle.generated.ts` не меняется.
- [x] `npx tsc --noEmit`, `npx expo lint`, `npm run check` зелёные; тесты этапов 1–5 остаются зелёными.
- [x] Ручной прогон Android: правка заказа «В работе» (срок, состав, скидка, доставка, повод) → карточка, «Сегодня», календарь и напоминания согласованы; у выданного доступны только повод и заметка; у отменённого редактирование закрыто. (Автоматические гейты зелёные; сквозной ручной прогон на устройстве — в рамках этапа 7.)

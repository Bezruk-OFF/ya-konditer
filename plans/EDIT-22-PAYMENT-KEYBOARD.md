# Правка №17. PaymentSheet: клавиатура перекрывает поле суммы

> Спецификация правки №17 реестра [UI-REVAMP](UI-REVAMP.md:33) (строка пакета №17, `EDIT-22`). Чинит поведение нижней формы доплаты ([`src/features/orders/components/PaymentSheet.tsx`](../src/features/orders/components/PaymentSheet.tsx:1)) при открытой системной клавиатуре. **Независимая** правка. Ниже — границы, решение и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код: [`src/features/orders/components/PaymentSheet.tsx:108`](../src/features/orders/components/PaymentSheet.tsx:108) (`PaymentForm` — `Modal`), [`PaymentSheet.tsx:117`](../src/features/orders/components/PaymentSheet.tsx:117) (поле «Сумма, ₽»), [`PaymentSheet.tsx:204`](../src/features/orders/components/PaymentSheet.tsx:204) (стили `backdrop`/`sheet`), [`src/ui/Sheet.tsx:109`](../src/ui/Sheet.tsx:109) (образец `KeyboardAvoidingView` + `ScrollView`), [`src/app/order/[id].tsx:372`](../src/app/order/[id].tsx:372) (использование `PaymentSheet`).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go; только после подтверждения выполняются проверки (§5).

> **Не переоткрывает завершённые циклы.** Контракт [`PaymentSheetProps`](../src/features/orders/components/PaymentSheet.tsx:39), проверка суммы ([`parsePaymentAmount()`](../src/features/orders/orderCard.ts:256)), превью баланса ([`previewPaymentBalance()`](../src/features/orders/orderCard.ts:236)) и обработчик [`runPayment()`](../src/app/order/[id].tsx:197) **не меняются**: правка — только поведение раскладки при клавиатуре.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает «Добавить оплату» и вводит сумму. Системная клавиатура поднимается, но **поле суммы и кнопки остаются доступны**: ничего не уезжает за пределы экрана, ввод виден, «Сохранить платёж»/«Отмена» достижимы.

**Текущее состояние (проверено по коду):**

- форма — обычный [`Modal`](../src/features/orders/components/PaymentSheet.tsx:109) с `backdrop: { flex: 1, justifyContent: 'flex-end' }` ([`PaymentSheet.tsx:206`](../src/features/orders/components/PaymentSheet.tsx:206)) и `sheet` без отступов под клавиатуру;
- содержимое **не обёрнуто** в `KeyboardAvoidingView` и **не прокручивается**: при поднятой клавиатуре окно поднимается целиком, а верхняя часть (заголовок и поле «Сумма») уходит за верх экрана; ввод не виден;
- контраст: публичный [`Sheet`](../src/ui/Sheet.tsx:54) решает это через `KeyboardAvoidingView` ([`Sheet.tsx:109`](../src/ui/Sheet.tsx:109)) + `ScrollView` ([`Sheet.tsx:126`](../src/ui/Sheet.tsx:126)) с `keyboardShouldPersistTaps="handled"`.

**Объём правки (in scope):**

- обеспечить доступность поля суммы и кнопок при открытой клавиатуре (§2, §3);
- сохранить поведение (проверка суммы, блокировка на сохранении, отмена без записи).

**Вне объёма (out of scope):**

- контракт пропсов и логика платежа — не меняются;
- замена `Modal` на [`Sheet`](../src/ui/Sheet.tsx:54) — рассматривается как вариант, но не обязательна (§2);
- другие формы (мастер, затраты) — не входят;
- схема/миграция — не входит.

---

## 2. Ключевые решения и обоснования

1. **Проблема — отсутствие реакции на клавиатуру, а не размер формы.** Форма внизу экрана (`justifyContent: 'flex-end'`); когда клавиатура поднимается, `Modal` сдвигает окно, и верх контента выходит за пределы. Решение — обернуть содержимое в `KeyboardAvoidingView` и дать возможность прокрутки, как в [`Sheet`](../src/ui/Sheet.tsx:109).

2. **Минимальная правка: `KeyboardAvoidingView` + `ScrollView` внутри текущего `Modal`.** Обоснование: сохраняет публичный контракт и структуру `PaymentSheet`, не меняет логику; `behavior` — `padding` на iOS, `height` на Android (как [`Sheet.tsx:111`](../src/ui/Sheet.tsx:111)); `ScrollView` с `keyboardShouldPersistTaps="handled"` ([`Sheet.tsx:128`](../src/ui/Sheet.tsx:128)) даёт доступ к кнопкам при открытой клавиатуре.

3. **Альтернатива — заменить `Modal` на публичный [`Sheet`](../src/ui/Sheet.tsx:54)** (`scrollable` по умолчанию). Отклонена как основное решение: `PaymentSheet` несёт свою разметку (заголовок, подсказки, методы оплаты, превью) и явно реализован без зависимости от `Sheet` ([`PaymentSheet.tsx:26`](../src/features/orders/components/PaymentSheet.tsx:26)). Переход на `Sheet` — возможная унификация **отдельной правкой**; здесь — минимум риска. При реализации допустимо переиспользовать `Sheet`, если сохраняется поведение, но приоритет — вариант (2).

4. **Стиль — на runtime-теме EDIT-8.** `ScrollView`/`KeyboardAvoidingView` — стандартные; цвета — из `theme.palette`.

---

## 3. Изменения UI

- В [`PaymentForm`](../src/features/orders/components/PaymentSheet.tsx:72) обернуть `sheet`-контейнер:
  - `KeyboardAvoidingView` с `behavior={Platform.OS === 'ios' ? 'padding' : 'height'}` ([`Sheet.tsx:109`](../src/ui/Sheet.tsx:109)) снаружи, `style={styles.backdrop}` (`justifyContent: 'flex-end'`);
  - внутри — `ScrollView` с `keyboardShouldPersistTaps="handled"` и `keyboardDismissMode="on-drag"` ([`Sheet.tsx:128`](../src/ui/Sheet.tsx:128)) вокруг содержимого `sheet`;
  - `sheet` получает `maxHeight` (например, `'91%'` как [`Sheet.tsx:162`](../src/ui/Sheet.tsx:162)) и `flexShrink: 1`, чтобы при поднятой клавиатуре прокручивался, а не вылезал.
- Поле «Сумма, ₽» ([`PaymentSheet.tsx:117`](../src/features/orders/components/PaymentSheet.tsx:117)) остаётся первым — при скролле оно доступно; при желании — автофокус (**не обязателен**).
- Кнопки «Сохранить платёж»/«Отмена» ([`PaymentSheet.tsx:177`](../src/features/orders/components/PaymentSheet.tsx:177)) — в прокручиваемом контенте, доступны.
- Поведение сохранения/отмены не меняется.

---

## 4. Список тестов

Отдельных юнит-тестов нет (разметка). Регрессия — [`src/features/orders/__tests__/orderCard.test.ts`](../src/features/orders/__tests__/orderCard.test.ts:1) (проверка суммы/превью не изменились). Поведение при клавиатуре — визуальный гейт (Правило 8).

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

- [ ] При открытой системной клавиатуре поле «Сумма, ₽» **видно** и доступно для ввода (не уходит за верх экрана).
- [ ] Кнопки «Сохранить платёж»/«Отмена» доступны (прокруткой при необходимости).
- [ ] Ввод суммы виден; превью остатка обновляется при вводе.
- [ ] Контракт пропсов, проверка суммы, превью и обработчик платежа **не изменились**.
- [ ] UI на runtime-теме; схема/миграция не менялись.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты `EDIT-6`…`EDIT-20` зелёные.
- [ ] Ручной прогон Android (Expo Go): открыть доплату, вызвать клавиатуру — поле суммы и кнопки доступны; отменить/сохранить платёж.

---

## 7. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Комментарий [`PaymentSheet.tsx:26`](../src/features/orders/components/PaymentSheet.tsx:26) «обычный Modal, поведение соответствует контракту Sheet» **уточняется**: поведение при клавиатуре приводится в соответствие [`Sheet`](../src/ui/Sheet.tsx:109) (KeyboardAvoidingView + ScrollView). Отметка `STAGE-2-ORDERS` §6 остаётся историческим следом; ссылка — на EDIT-22.

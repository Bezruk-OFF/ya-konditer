# Правка №16. Мастер «Создать заказ»

> Спецификация правки №16 реестра [UI-REVAMP](UI-REVAMP.md:33) (строка пакета №16, `EDIT-21`). Три точечные правки мастера создания заказа ([`src/features/orders/components/OrderWizard.tsx`](../src/features/orders/components/OrderWizard.tsx:1)). **Независимая** правка. Ниже — границы, решения и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-24. Связанный код: [`src/features/orders/components/wizard/WizardSteps.tsx:235`](../src/features/orders/components/wizard/WizardSteps.tsx:235) (блок «Предварительная сумма»), [`WizardSteps.tsx:449`](../src/features/orders/components/wizard/WizardSteps.tsx:449) (блок «Стоимость заказа» с «Итого»), [`OrderWizard.tsx:369`](../src/features/orders/components/OrderWizard.tsx:369) («Итого» в футере), [`OrderWizard.tsx:284`](../src/features/orders/components/OrderWizard.tsx:284) (кнопка «Назад» — `Choice`), [`src/app/order/[id].tsx:414`](../src/app/order/[id].tsx:414) (эталон стиля «Назад»), [`src/app/catalog/index.tsx:170`](../src/app/catalog/index.tsx:170) (эталон стиля «Назад»), [`WizardSteps.tsx:306`](../src/features/orders/components/wizard/WizardSteps.tsx:306) (подсказка «выходной день»), [`src/ui/Button.tsx:15`](../src/ui/Button.tsx:15), [`src/ui/theme.ts:1`](../src/ui/theme.ts:1) (тона).

> **Визуальный гейт (Правило 8, [UI-REVAMP](UI-REVAMP.md:15)).** Правка видима на экране: после реализации исполнитель останавливается до прогона `tsc`/`lint`/`test` и просит заказчика проверить результат в Expo Go; только после подтверждения выполняются проверки (§5).

> **Не переоткрывает завершённые циклы.** Расчёты мастера ([`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:1)), предупреждение о выходном (EDIT-7 §6.6) и предупреждение о предоплате **не переоткрываются**: правка — только подача.

---

## 1. Границы и цель

**Сквозной сценарий.** В мастере «Новый заказ» **нет дубля суммы**: «Предварительная сумма» на шаге изделий убрана, остаётся «Итого» в футере (виден на всех шагах, начиная с изделий). Кнопка **«Назад»** выглядит как общая навигация приложения (как в карточке заказа/каталоге), а не как выбор-кнопка. Подсказка про **выходной день** на шаге 3 выделена акцентом, а не сливается с прочим текстом.

**Текущее состояние (проверено по коду):**

- на шаге изделий (step 1) секция «Предварительная сумма» ([`WizardSteps.tsx:235`](../src/features/orders/components/wizard/WizardSteps.tsx:235)) показывает `AmountRow label="Позиции"`; «Итого» в футере ([`OrderWizard.tsx:369`](../src/features/orders/components/OrderWizard.tsx:369)) показывается при `step > 0` — то есть **уже** дублирует понятие суммы;
- на шаге 3 (step 2) секция «Стоимость заказа» ([`WizardSteps.tsx:449`](../src/features/orders/components/wizard/WizardSteps.tsx:449)) содержит и «Позиции/Скидка/Доставка/Итого» — это осмысленная детализация, её **не трогаем**;
- кнопка «Назад» — [`Choice label="Назад"`](../src/features/orders/components/OrderWizard.tsx:285) (стиль выбора), отличается от текстового «Назад» в карточке заказа ([`order/[id].tsx:397`](../src/app/order/[id].tsx:397)) и каталоге ([`catalog/index.tsx:170`](../src/app/catalog/index.tsx:170));
- подсказка «выходной день» — [`WizardHint`](../src/features/orders/components/wizard/WizardFields.tsx:136) ([`WizardSteps.tsx:306`](../src/features/orders/components/wizard/WizardSteps.tsx:306)) — нейтральным тоном.

**Объём правки (in scope):**

- убрать блок «Предварительная сумма» на шаге изделий (§2, §3.1);
- привести кнопку «Назад» к общему стилю (§2, §3.2);
- выделить подсказку «выходной день» акцентом (§2, §3.3).

**Вне объёма (out of scope):**

- расчёты и валидация ([`evaluateOrderDraft()`](../src/features/orders/orderWizard.ts:1)) — не меняются;
- секция «Стоимость заказа» на шаге 3 (детализация) — сохраняется;
- футер «Итого» ([`OrderWizard.tsx:369`](../src/features/orders/components/OrderWizard.tsx:369)) — сохраняется;
- поведение предупреждений и сохранение заказа — не меняются;
- схема/миграция — не входит.

---

## 2. Ключевые решения и обоснования

1. **Блок «Предварительная сумма» избыточен — подтверждено.** Он показывает только `itemsAmount` на шаге изделий ([`WizardSteps.tsx:236`](../src/features/orders/components/wizard/WizardSteps.tsx:236)), тогда как «Итого» уже выводится в футере на всех шагах ≥ 1 ([`OrderWizard.tsx:369`](../src/features/orders/components/OrderWizard.tsx:369)). Дубль суммы → убрать целиком секцию ([`WizardSteps.tsx:235`](../src/features/orders/components/wizard/WizardSteps.tsx:235)–237), **оставить «Итого»** в футере. Обоснование: «Итого» — единственная сумма, видимая всегда; «позиции как сумма» дублирует её и называет иначе («Предварительная сумма»).

2. **«Назад» — общий навигационный текст, а не выбор.** Эталон — текстовый «Назад» ([`order/[id].tsx:414`](../src/app/order/[id].tsx:414): `fontSize.body`, `fontWeight: '600'`, `color: cocoa500`). В мастере [`Choice`](../src/features/orders/components/wizard/WizardFields.tsx:182) — это кнопка-вариант (со своим стилем/состоянием `selected`), семантически неверная для «Назад». Заменить на текстовую кнопку того же стиля, сохранив `triggerRef` ([`OrderWizard.tsx:285`](../src/features/orders/components/OrderWizard.tsx:285)) для [`SheetTriggerContext`](../src/ui/Sheet.tsx:50). Обоснование: единый язык навигации во всём приложении; «Назад» не является выбором.

3. **Подсказка «выходной день» — акцентный тон.** Сейчас [`WizardHint`](../src/features/orders/components/wizard/WizardFields.tsx:136) — нейтральный (`textMuted`). Выделить контейнером с фоном `warningSoft` и текстом `warning` (тома есть в палитре, [`CalendarMonth.tsx:540`](../src/features/orders/components/CalendarMonth.tsx:540) использует `holidaySoft`/`holiday`). Обоснование: предупреждение о выходном важно для планирования, но не запрещает сохранение (EDIT-7 §6.6 — подсказка, не запрет) — акцентный, но не блокирующий стиль.

4. **UI на runtime-теме EDIT-8.** Тона из `theme.palette`; прямых импортов `palette` нет.

---

## 3. Изменения UI

### 3.1. Убрать дубль суммы

- Удалить секцию «Предварительная сумма» ([`WizardSteps.tsx:235`](../src/features/orders/components/wizard/WizardSteps.tsx:235)–237).
- «Итого» в футере ([`OrderWizard.tsx:369`](../src/features/orders/components/OrderWizard.tsx:369)) сохраняется — это единственная сумма шага.
- Секцию «Стоимость заказа» ([`WizardSteps.tsx:449`](../src/features/orders/components/wizard/WizardSteps.tsx:449)) **не трогать** (детализация позиций/скидки/доставки уместна на шаге деталей).

### 3.2. Кнопка «Назад» к общему стилю

- Заменить [`Choice label="Назад"`](../src/features/orders/components/OrderWizard.tsx:285) на текстовую кнопку со стилем `.back` — как [`BackButton`](../src/app/order/[id].tsx:392) в карточке заказа (шрифт `body`, `600`, цвет `cocoa500`), с `accessibilityRole="button"`, `accessibilityLabel="Назад"`, зоной нажатия ≥ `hitSlopSize`.
- Сохранить `triggerRef={backTrigger}` ([`OrderWizard.tsx:285`](../src/features/orders/components/OrderWizard.tsx:285)) — иначе [`Sheet`](../src/ui/Sheet.tsx:50) не восстановит фокус.
- Логика [`back()`](../src/features/orders/components/OrderWizard.tsx:189) не меняется.

### 3.3. Акцент подсказки «выходной день»

- [`WizardHint`](../src/features/orders/components/wizard/WizardFields.tsx:136) о выходном ([`WizardSteps.tsx:306`](../src/features/orders/components/wizard/WizardSteps.tsx:306)) обернуть в контейнер с фоном `warningSoft`, рамкой/акцентом `warning`, текстом `warning` (или `cocoa900`) — по образцу выделенного блока ошибки ([`order/[id].tsx:419`](../src/app/order/[id].tsx:419) `errorCard`).
- Можно добавить компонент `WizardNotice` рядом с [`WizardHint`](../src/features/orders/components/wizard/WizardFields.tsx:136) — переиспользуемое акцентное сообщение (на будущее: предупреждение о предоплате). Обоснование: единый акцентный паттерн вместо разовой разметки.
- Текст не меняется; сохранение заказа не блокируется (EDIT-7 §6.6 не переоткрывается).

---

## 4. Список тестов

| Уровень | Файл | Что проверяем |
|---|---|---|
| Регрессия | [`src/features/orders/__tests__/orderWizard.test.ts`](../src/features/orders/__tests__/orderWizard.test.ts:1) | `evaluateOrderDraft`/шаги/валидация **не изменились** (правка — подача) |

Новых доменных тестов не требуется; разметка — визуальный гейт.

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

- [ ] На шаге изделий **нет** блока «Предварительная сумма»; «Итого» в футере сохранено.
- [ ] Кнопка «Назад» выглядит как общий навигационный текст (как в карточке заказа/каталоге); восстановление фокуса шита работает.
- [ ] Подсказка «выходной день» на шаге 3 выделена акцентным тоном; сохранение заказа по-прежнему не блокируется.
- [ ] Секция «Стоимость заказа» (шаг 3) и футер «Итого» не изменены.
- [ ] Расчёты/валидация/шаги мастера не изменились; UI на runtime-теме; схема не менялась.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; тесты `EDIT-6`…`EDIT-20` зелёные.
- [ ] Ручной прогон Android (Expo Go): на шаге изделий одна сумма; «Назад» как в навигации; выходной выделен.

---

## 7. Пометки о пересмотре (правило «не удалять выполненные пункты»)

- Блок «Предварительная сумма» ([`WizardSteps.tsx:235`](../src/features/orders/components/wizard/WizardSteps.tsx:235)) **удаляется** как дубль «Итого»: отметка `STAGE-2-ORDERS` §5 остаётся историческим следом; ссылка — на EDIT-21.
- Предупреждение о выходном (EDIT-7 §6.6) **не переоткрывается**: меняется только тон подачи.

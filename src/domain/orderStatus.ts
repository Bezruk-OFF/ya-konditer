/**
 * Статусы заказа — конечный автомат, а не свободный список.
 *
 * Почему именно автомат. Статус заказа — это не ярлык, который кондитер
 * выбирает по настроению, а состояние процесса: подтвердил, начал печь, готово,
 * выдал. Если разрешить любые переходы, статистика и отчёты перестают отражать
 * реальность: заказ, проскочивший «в работе» мимо «подтверждён», ломает
 * картину загрузки, а возврат из «выдан» в «новый» задним числом переписывает
 * уже закрытый месяц.
 *
 * Схема переходов из `plans/PLAN.md` (раздел 7):
 *
 * ```
 * Новый → Подтверждён → В работе → Готов → Выдан
 *    ↘ Отменён (из любого, кроме Выдан)
 * ```
 *
 * Модуль чистый: не зависит от React и от базы данных, поэтому проверяется
 * юнит-тестами без запуска устройства.
 *
 * Список статусов объявлен здесь, а не в `src/data/schema.ts`, потому что
 * у статусов есть поведение (правила переходов), и правило зависимостей
 * `domain → data` не должно работать в обратную сторону. Остальные перечисления
 * остаются в схеме: у них нет логики, только набор значений.
 */

import { formatKopecks } from './money';
import type { Kopecks } from './money';

/**
 * Все состояния заказа.
 *
 * Порядок не случаен: это последовательность работы над заказом, поэтому
 * `cancelled` стоит последним — он выпадает из потока, и его нельзя
 * поставить в середину списка для интерфейса.
 */
export const ORDER_STATUSES = [
  'new',
  'confirmed',
  'in_progress',
  'ready',
  'delivered',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Рабочая последовательность без отмены: используется для прогресса
 * на карточке заказа («шаг 2 из 4») и для сортировки списков.
 */
export const ORDER_STATUS_FLOW = ['new', 'confirmed', 'in_progress', 'ready', 'delivered'] as const;

/** Русские подписи. Единственное место, где статус превращается в текст. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'Новый',
  confirmed: 'Подтверждён',
  in_progress: 'В работе',
  ready: 'Готов',
  delivered: 'Выдан',
  cancelled: 'Отменён',
};

/**
 * Матрица допустимых переходов.
 *
 * Читается как «из какого состояния в какие можно попасть».
 * Отмена доступна из любого состояния, кроме «Выдан»: выданный заказ —
 * это факт, который уже повлиял на деньги и статистику, отменить его
 * нельзя, можно только оформить возврат отдельной записью.
 */
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['ready', 'cancelled'],
  ready: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

/**
 * Данные заказа, влияющие на решение о переходе.
 *
 * Суммы считает `src/domain/balance.ts`; сюда они приходят готовыми —
 * у переходов нет собственного расчёта денег и не должно быть. Одно место
 * для расчёта остатка означает, что карточка заказа и предупреждение
 * о выдаче неоплаченного заказа всегда показывают одно и то же число.
 *
 * Поля необязательны: экран может проверить переход до того, как платежи
 * загружены. Тогда переход пройдёт без предупреждения — это честнее,
 * чем показать предупреждение, посчитанное по неполным данным.
 */
export interface TransitionContext {
  /** Сколько денег уже получено по заказу, в копейках. */
  paidKopecks?: Kopecks | undefined;
  /** Сколько осталось получить, в копейках. */
  remainingKopecks?: Kopecks | undefined;
}

/**
 * Результат проверки перехода.
 *
 * Три исхода, и их важно различать в интерфейсе:
 * - `allowed: true` без `warning` — обычный шаг, можно делать молча;
 * - `allowed: true` с `warning` — можно, но кондитер должен подумать
 *   (например, выдача неоплаченного заказа);
 * - `allowed: false` с `reason` — нельзя, и кнопку показывать не нужно.
 */
export interface TransitionCheck {
  allowed: boolean;
  /** Почему переход запрещён. Заполнено только при `allowed: false`. */
  reason?: string;
  /** О чём стоит подумать перед переходом. Заполнено при `allowed: true`. */
  warning?: string;
}

/** Проверяет, что значение — известный статус заказа. */
export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

/**
 * Завершён ли заказ: выдан или отменён.
 *
 * Терминальные состояния нужны интерфейсу, чтобы не показывать кнопки
 * действий у закрытого заказа, и отчётам — чтобы отделить текущую работу
 * от завершённой.
 */
export function isTerminalStatus(status: OrderStatus): boolean {
  return status === 'delivered' || status === 'cancelled';
}

/**
 * Идёт ли работа по заказу: заказ не выдан и не отменён.
 *
 * Именно эти заказы показываются на экране «Сегодня» и считаются загрузкой.
 */
export function isActiveStatus(status: OrderStatus): boolean {
  return !isTerminalStatus(status);
}

/** Группа статуса для настройки видимости в календаре (правка №29 EDIT-29). */
export type CalendarStatusGroup = 'active' | 'delivered' | 'cancelled';

/**
 * Группа статуса: активные (new/confirmed/in_progress/ready), выданные,
 * отменённые. Переиспользует isActiveStatus/isTerminalStatus — второго словаря
 * статусов нет.
 */
export function calendarStatusGroup(status: OrderStatus): CalendarStatusGroup {
  if (status === 'delivered') return 'delivered';
  if (status === 'cancelled') return 'cancelled';
  return 'active';
}

/** Можно ли перейти из одного состояния в другое. */
export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Статусы, в которые можно перейти из текущего.
 *
 * Используется для кнопок на карточке заказа: набор кнопок определяется
 * автоматом, а не экраном. Добавили переход в правилах — он появился в интерфейсе.
 */
export function availableTransitions(from: OrderStatus): OrderStatus[] {
  return [...ORDER_STATUS_TRANSITIONS[from]];
}

/**
 * Следующий шаг по рабочей последовательности.
 *
 * `null` у терминальных состояний и у отмены. Нужен для главной кнопки
 * карточки заказа («Перевести в работу»), чтобы кондитер не выбирал
 * из списка там, где путь один.
 */
export function nextStatus(status: OrderStatus): OrderStatus | null {
  const index = ORDER_STATUS_FLOW.indexOf(status as (typeof ORDER_STATUS_FLOW)[number]);
  if (index < 0 || index === ORDER_STATUS_FLOW.length - 1) return null;

  return ORDER_STATUS_FLOW[index + 1] ?? null;
}

/**
 * Предупреждение о переходе, зависящее от денег заказа.
 *
 * Вынесено отдельно, потому что простой режим переиспользует ту же семантику:
 * предупреждение — правило домена, а не экрана. `undefined` означает
 * «переход молчаливый».
 */
function transitionWarning(to: OrderStatus, context: TransitionContext): string | undefined {
  const remaining = context.remainingKopecks ?? 0;
  const paid = context.paidKopecks ?? 0;

  // Выдача неоплаченного заказа разрешена: кондитер знает свои договорённости
  // с клиентом, и запрет заставил бы его обходить приложение.
  if (to === 'delivered' && remaining > 0) {
    return `Заказ не оплачен полностью: остаток ${formatKopecks(remaining)}. Закрыть как выданный?`;
  }

  // Отмена оплаченного заказа — повод напомнить про возврат денег:
  // иначе в отчёте останутся полученные суммы по отменённому заказу.
  if (to === 'cancelled' && paid > 0) {
    return `По заказу получено ${formatKopecks(paid)}. При отмене нужно вернуть деньги клиенту.`;
  }

  return undefined;
}

/**
 * Полная проверка перехода: разрешён ли и о чём предупредить.
 *
 * Отдельно от `canTransition`, потому что часть запретов и предупреждений
 * зависит от данных заказа, а не только от названий состояний. Логика
 * предупреждений держится здесь, а не на экране: правило «выдавать
 * неоплаченный заказ можно, но осознанно» — доменное.
 */
export function checkTransition(
  from: OrderStatus,
  to: OrderStatus,
  context: TransitionContext = {},
): TransitionCheck {
  if (from === to) {
    return { allowed: false, reason: `Заказ уже в статусе «${ORDER_STATUS_LABELS[to]}»` };
  }

  if (!canTransition(from, to)) {
    return {
      allowed: false,
      reason: `Из статуса «${ORDER_STATUS_LABELS[from]}» нельзя перейти в «${ORDER_STATUS_LABELS[to]}»`,
    };
  }

  const warning = transitionWarning(to, context);
  return warning === undefined ? { allowed: true } : { allowed: true, warning };
}

/**
 * Строит контекст перехода из готового баланса заказа.
 *
 * Связка двух модулей в одном месте: экран заказа передаёт результат
 * `calculateOrderBalance`, а не выковыривает из него поля вручную. Так
 * добавление нового предупреждения по деньгам не потребует правок на экранах —
 * достаточно расширить эту функцию.
 */
export function transitionContextFromBalance(balance: {
  paid: Kopecks;
  due: Kopecks;
}): TransitionContext {
  return { paidKopecks: balance.paid, remainingKopecks: balance.due };
}

/**
 * Бросает ошибку, если переход недопустим.
 *
 * Применяется в репозитории перед записью статуса: правило должно работать
 * на уровне данных, а не только в интерфейсе. Экран можно случайно обойти,
 * репозиторий — нет.
 */
export function assertTransitionAllowed(
  from: OrderStatus,
  to: OrderStatus,
  context: TransitionContext = {},
): void {
  const check = checkTransition(from, to, context);
  if (!check.allowed) {
    throw new Error(check.reason ?? `Недопустимый переход: ${from} → ${to}`);
  }
}

// ---------------------------------------------------------------------------
// Простой режим статусов (политика видимого набора).
//
// Полный автомат выше сохраняется целиком: значения, переходы и публичный
// контракт не меняются. «Простой режим» — слой политики поверх него, как решил
// архитектор: кондитеру видны только «В работе», «Выдан», «Отменён», новые
// заказы создаются сразу в `in_progress`, а сохранённые `new`, `confirmed`,
// `ready` продолжают распознаваться и обслуживаться.
//
// Простые переходы включают полный автомат и добавляют пользовательский шаг
// «В работе» → «Выдан», которого нет в расширенном цикле (там между работой
// и выдачей стоит `ready`). Действие по-прежнему проверяется по фактическому
// сохранённому статусу, поэтому старые заказы проходят через свой цикл
// `new → confirmed → in_progress → ready → delivered` без потери значений.
// ---------------------------------------------------------------------------

/**
 * Видимые статусы простого режима — в порядке рабочего цикла кондитера.
 *
 * Объявлен через `satisfies`, поэтому список не расширяется значениями вне
 * домена, а каждый элемент остаётся известным `OrderStatus`. Остальные
 * значения (`new`, `confirmed`, `ready`) сохранены в `ORDER_STATUSES` и не
 * удалены: они нужны для распознавания данных и будущего расширенного режима.
 */
export const SIMPLE_VISIBLE_STATUSES = [
  'in_progress',
  'delivered',
  'cancelled',
] as const satisfies readonly OrderStatus[];

/**
 * Простой статус для отображения сохранённого значения.
 *
 * `new`, `confirmed` и `ready` — старые состояния расширенного цикла, которых
 * нет в видимом наборе. Они показываются как «В работе» (`in_progress`): под
 * ними заказ ещё не выдан и не отменён, то есть действительно в работе.
 * Возвращается уже известный `OrderStatus`, а не произвольная строка, поэтому
 * результат безопасно подавать в подписи, цвета и проверки переходов.
 */
export function toSimpleStatus(status: OrderStatus): OrderStatus {
  return status === 'delivered' || status === 'cancelled' ? status : 'in_progress';
}

/** Видимый ли это статус простого режима. */
export function isSimpleVisibleStatus(status: OrderStatus): boolean {
  return (SIMPLE_VISIBLE_STATUSES as readonly OrderStatus[]).includes(status);
}

/**
 * Переходы простого режима из фактического сохранённого статуса.
 *
 * Возвращает целевые статусы, разрешённые кнопками карточки:
 *
 * - видимые «В работе» / «Выдан» / «Отменён» → «Выдан» и «Отменён»
 *   (выдача напрямую из работы, без шага `ready`);
 * - сохранённые `new`, `confirmed` → сверху добавляется шаг цикла
 *   (`confirmed` / `in_progress`), чтобы старый заказ можно было довести
 *   до работы, не теряя его сохранённое значение;
 * - сохранённый `ready` → «Выдан» и «Отменён» (для него `ready` уже пройден).
 *
 * Видимый набор пересекается с доменным: все переходы, разрешённые полным
 * автоматом, остаются разрешёнными. Дубликаты не возвращаются, порядок
 * стабилен, массив — новый, чтобы экран не мог испортить правила.
 */
export function simpleTransitions(from: OrderStatus): OrderStatus[] {
  if (from === 'delivered' || from === 'cancelled') return [];

  const result: OrderStatus[] = [];

  // Сохранённый шаг расширенного цикла — только для `new` / `confirmed`:
  // их нужно довести до работы, не потеряв сохранённое значение. У `in_progress`
  // шага `ready` в простом режиме нет (выдача идёт напрямую), а `ready` свой
  // шаг уже прошёл.
  if (from === 'new' || from === 'confirmed') {
    const cycleStep = nextStatus(from);
    if (cycleStep !== null) result.push(cycleStep);
  }

  if (canTransition(from, 'delivered') || isActiveStatus(from)) result.push('delivered');
  if (canTransition(from, 'cancelled') || isActiveStatus(from)) result.push('cancelled');

  return result;
}

/** Основное (первое) действие простого режима или `null` у терминальных. */
export function simplePrimaryTransition(from: OrderStatus): OrderStatus | null {
  return simpleTransitions(from)[0] ?? null;
}

/**
 * Проверка перехода простого режима: разрешён ли и о чём предупредить.
 *
 * Отличие от [`checkTransition`](orderStatus.ts:179) только в одном: к полному
 * автомату добавляется пользовательский шаг `in_progress → delivered`. Все
 * прочие правила — включая предупреждения по деньгам и запреты — те же, потому
 * что тексты живут в одном месте (`transitionWarning`).
 */
export function checkSimpleTransition(
  from: OrderStatus,
  to: OrderStatus,
  context: TransitionContext = {},
): TransitionCheck {
  if (!isSimpleVisibleStatus(to)) {
    return {
      allowed: false,
      reason: `В простом режиме нельзя перейти в статус «${ORDER_STATUS_LABELS[to]}»`,
    };
  }

  if (from === to) {
    return { allowed: false, reason: `Заказ уже в статусе «${ORDER_STATUS_LABELS[to]}»` };
  }

  if (!simpleTransitions(from).includes(to)) {
    return {
      allowed: false,
      reason: `Из статуса «${ORDER_STATUS_LABELS[from]}» нельзя перейти в «${ORDER_STATUS_LABELS[to]}»`,
    };
  }

  const warning = transitionWarning(to, context);
  return warning === undefined ? { allowed: true } : { allowed: true, warning };
}

/**
 * Бросает ошибку, если переход простого режима недопустим.
 *
 * Используется репозиторием перед записью статуса: правило должно работать на
 * уровне данных, а не только в интерфейсе. Экран можно случайно обойти,
 * репозиторий — нет.
 */
export function assertSimpleTransitionAllowed(
  from: OrderStatus,
  to: OrderStatus,
  context: TransitionContext = {},
): void {
  const check = checkSimpleTransition(from, to, context);
  if (!check.allowed) {
    throw new Error(check.reason ?? `Недопустимый переход: ${from} → ${to}`);
  }
}

// ---------------------------------------------------------------------------
// Политика редактирования заказа (правка №1).
//
// Правило домена, а не экрана: и карточка, и репозиторий читают один и тот же
// набор разрешённых полей, поэтому кнопку нельзя «обойти» — запись отвергнет
// запретную правку так же, как отвергает запрещённый переход. Политика строится
// по сохранённому статусу (не по экранной подписи `toSimpleStatus`): старые
// `new`/`confirmed`/`ready` не выданы и не отменены, поэтому открыты полностью.
//
// Модуль остаётся чистым: ни React, ни базы.
// ---------------------------------------------------------------------------

/** Поле заказа, которое пользователь потенциально может изменить. */
export type OrderEditField =
  'due' | 'reason' | 'note' | 'delivery' | 'items' | 'discount' | 'reminders';

/** Поля, доступные для правки при текущем статусе. */
export interface OrderEditPolicy {
  /** Доступные поля в детерминированном порядке. */
  fields: readonly OrderEditField[];
  /** Открыто ли редактирование: есть хотя бы одно поле. */
  editable: boolean;
  /** Почему закрыто, для интерфейса; заполнено только при `editable === false`. */
  reason?: string;
}

/**
 * Все поля невыданного заказа, в детерминированном порядке из таблицы §3.
 *
 * Поле `reminders` (правка №6) относится к невыданному заказу: у `delivered`
 * и `cancelled` напоминания не создаются, поэтому в этих статусах оно скрыто.
 */
const ALL_EDIT_FIELDS = [
  'due',
  'reason',
  'note',
  'delivery',
  'items',
  'discount',
  'reminders',
] as const;

/** Выданный заказ: только «текстовые» поля, не влияющие на деньги и отчёты. */
const DELIVERED_EDIT_FIELDS = ['reason', 'note'] as const;

/**
 * Политика редактирования по сохранённому статусу.
 *
 * - `new`, `confirmed`, `in_progress`, `ready` (невыданные, не отменённые) — всё;
 * - `delivered` (выдан) — только `reason`/`note`;
 * - `cancelled` (отменён) — закрыто.
 */
export function orderEditPolicy(status: OrderStatus): OrderEditPolicy {
  if (status === 'cancelled') {
    return { fields: [], editable: false, reason: 'Заказ отменён: редактирование закрыто' };
  }
  if (status === 'delivered') {
    return { fields: DELIVERED_EDIT_FIELDS, editable: true };
  }
  return { fields: ALL_EDIT_FIELDS, editable: true };
}

/**
 * Разрешено ли поле при текущей политике.
 *
 * Вспомогательный предикат вместо сравнения массивов на экране: правило
 * остаётся в домене, а вызывающий код не зависит от формы `fields`.
 */
export function canEditField(policy: OrderEditPolicy, field: OrderEditField): boolean {
  return policy.fields.includes(field);
}

/** Сахар для показа кнопки «Редактировать»: есть ли хоть одно доступное поле. */
export function isOrderEditable(status: OrderStatus): boolean {
  return orderEditPolicy(status).editable;
}

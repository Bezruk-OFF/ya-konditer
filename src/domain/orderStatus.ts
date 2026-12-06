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

  const remaining = context.remainingKopecks ?? 0;
  const paid = context.paidKopecks ?? 0;

  // Выдача неоплаченного заказа разрешена: кондитер знает свои договорённости
  // с клиентом, и запрет заставил бы его обходить приложение.
  if (to === 'delivered' && remaining > 0) {
    return {
      allowed: true,
      warning: `Заказ не оплачен полностью: остаток ${formatKopecks(remaining)}. Закрыть как выданный?`,
    };
  }

  // Отмена оплаченного заказа — повод напомнить про возврат денег:
  // иначе в отчёте останутся полученные суммы по отменённому заказу.
  if (to === 'cancelled' && paid > 0) {
    return {
      allowed: true,
      warning: `По заказу получено ${formatKopecks(paid)}. При отмене нужно вернуть деньги клиенту.`,
    };
  }

  return { allowed: true };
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

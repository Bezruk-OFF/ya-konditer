/**
 * Баланс заказа: сколько получено, сколько осталось, просрочен ли долг.
 *
 * Почему отдельный модуль, а не пара строк на экране заказа. Баланс читают
 * минимум пять мест: карточка заказа, экран «Сегодня», список заказов,
 * финансовая сводка и расчёт налога. Если каждая из них посчитает остаток
 * по-своему, расхождения появятся обязательно — и первыми их заметят
 * не разработчики, а кондитер, сверяющий цифры с тетрадью.
 *
 * Модуль чистый: ни React, ни базы данных. Суммы приходят готовыми,
 * поэтому он проверяется юнит-тестами без запуска устройства.
 *
 * Ключевые определения (из `plans/PLAN.md`, раздел 7):
 *
 * ```
 * paid = Σ payments
 * due  = total_amount − paid
 * isOverdue = due > 0 && due_date < today
 * ```
 */

import { daysUntil, isOverdue } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { sumKopecks } from './money';
import type { Kopecks } from './money';

/**
 * Платёж в объёме, который нужен балансу.
 *
 * Только сумма: балансу важно «сколько получено», а не «когда». Даты платежей
 * понадобятся расчёту налога и выручке за период — это отдельный модуль,
 * и он запросит их сам. Держать здесь неиспользуемое поле `paidAt` означало бы
 * обязывать каждую карточку заказа передавать данные, которые не читаются.
 */
export interface BalancePayment {
  amount: Kopecks;
}

/**
 * Заказ в объёме, который нужен балансу.
 *
 * Отдельный минимум полей вместо полного `Order`: так видно, какие данные
 * действительно влияют на расчёт, и модуль остаётся независимым от схемы.
 */
export interface BalanceOrder {
  /** Итог к оплате за вычетом скидки и с учётом доставки. */
  totalAmount: Kopecks;
  /** Срок выдачи: календарная дата `YYYY-MM-DD`, без времени. */
  dueDate: DateOnly;
  /** Платежи по заказу. Предоплата — это просто первый платёж. */
  payments: readonly BalancePayment[];
}

/** Итог расчёта баланса. */
export interface OrderBalance {
  /** Сумма к оплате по заказу. */
  total: Kopecks;
  /** Сколько денег реально получено. */
  paid: Kopecks;
  /**
   * Сколько осталось получить. Ноль при полной оплате.
   * При переплате не уходит в минус — см. `overpaid`.
   */
  due: Kopecks;
  /**
   * Насколько клиент переплатил. Отдельное поле, а не отрицательный `due`:
   * отрицательный остаток ломает сортировку списков («к оплате» показывает
   * минус) и любые проверки вида `due > 0`.
   */
  overpaid: Kopecks;
  /** Оплачен ли заказ полностью. */
  isPaid: boolean;
  /** Есть ли переплата. */
  isOverpaid: boolean;
  /** Просрочен ли долг: остаток больше нуля и срок прошёл. */
  isOverdue: boolean;
  /** Сколько дней осталось до срока; отрицательное значение — просрочка в днях. */
  daysUntilDue: number;
  /** Получено в процентах от суммы заказа. Для прогресс-бара оплаты. */
  paidPercent: number;
}

/**
 * Считает баланс заказа.
 *
 * `today` передаётся параметром, а не берётся из системных часов: иначе тест
 * «просроченный заказ» становился бы нестабильным — он проходил бы сегодня
 * и падал завтра. Та же причина, по которой даты вынесены в `src/lib/dates.ts`.
 */
export function calculateOrderBalance(order: BalanceOrder, today: DateOnly): OrderBalance {
  const total = Math.max(0, order.totalAmount);
  const paid = sumKopecks(order.payments.map((payment) => payment.amount));
  const difference = total - paid;

  // Остаток и переплата — разные величины. Отрицательный остаток пришлось бы
  // отдельно объяснять каждому месту, где он показывается.
  const due = Math.max(0, difference);
  const overpaid = Math.max(0, -difference);

  return {
    total,
    paid,
    due,
    overpaid,
    isPaid: due === 0,
    isOverpaid: overpaid > 0,
    isOverdue: due > 0 && isOverdue(order.dueDate, today),
    // Работа с календарными датами живёт в `src/lib/dates.ts`: она уже покрыта
    // тестами, включая поведение при смене часового пояса. Дублировать её здесь
    // означало бы завести второй источник ошибок и разойтись с календарём.
    daysUntilDue: daysUntil(order.dueDate, today),
    paidPercent: paidPercentOf(total, paid),
  };
}

/**
 * Оплачено в процентах от суммы заказа.
 *
 * Ограничено сотней: при переплате прогресс-бар не должен вылезать за границы,
 * а переплата показывается отдельной строкой.
 * При нулевой сумме — сто процентов: заказ на 0 ₽ оплачен по определению.
 */
function paidPercentOf(total: Kopecks, paid: Kopecks): number {
  if (total <= 0) return 100;
  if (paid <= 0) return 0;

  return Math.min(100, Math.round((paid / total) * 100));
}

/**
 * Сводит балансы нескольких заказов.
 *
 * Нужно для экрана «Сегодня» и финансовой сводки: сумма остатков к оплате
 * по всем заказам — это то, что кондитер хочет видеть одной строкой.
 * Просроченные остатки считаются отдельно: это деньги, которые пора требовать.
 */
export interface BalanceSummary {
  /** Общая сумма заказов. */
  total: Kopecks;
  /** Всего получено. */
  paid: Kopecks;
  /** Всего осталось получить. */
  due: Kopecks;
  /** Из остатка — то, что уже просрочено. */
  overdue: Kopecks;
  /** Количество заказов с непогашенным долгом. */
  unpaidCount: number;
  /** Количество просроченных заказов. */
  overdueCount: number;
  /** Количество полностью оплаченных заказов. */
  paidCount: number;
}

/** Считает сводку по списку балансов. */
export function summarizeBalances(balances: readonly OrderBalance[]): BalanceSummary {
  return {
    total: sumKopecks(balances.map((balance) => balance.total)),
    paid: sumKopecks(balances.map((balance) => balance.paid)),
    due: sumKopecks(balances.map((balance) => balance.due)),
    overdue: sumKopecks(
      balances.filter((balance) => balance.isOverdue).map((balance) => balance.due),
    ),
    unpaidCount: balances.filter((balance) => !balance.isPaid).length,
    overdueCount: balances.filter((balance) => balance.isOverdue).length,
    paidCount: balances.filter((balance) => balance.isPaid).length,
  };
}

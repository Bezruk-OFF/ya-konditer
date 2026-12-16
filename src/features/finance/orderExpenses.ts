/**
 * Чистая модель блока «Затраты заказа» (этап 5, §3.2, §7.3
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Модуль не зависит ни от React, ни от базы данных: на вход подаются уже
 * прочитанные строки расхода и поля заказа, на выходе — строки для показа,
 * итог затрат заказа и полная себестоимость. Это позволяет проверять правило
 * без устройства.
 *
 * Ключевой инвариант (решения №21, №29). Затраты заказа — **затраты
 * кондитера, а не доплата клиента**: они НЕ меняют итог заказа, суммы платежей
 * и остаток к оплате. Итог, оплачено и остаток считаются только по полям
 * заказа — тот же [`calculateOrderBalance()`](../../domain/balance.ts:90), что
 * и везде в приложении. Затраты прибавляются только к полной себестоимости:
 *
 * ```
 * order_full_cost = orders.cost_snapshot + Σ затрат заказа
 * ```
 */

import { calculateOrderBalance } from '@/domain/balance';
import type { ExpenseCategory } from '@/domain/finance';
import { totalExpenses } from '@/domain/finance';
import { sumKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import { orderProfitPreview } from '@/domain/orderProfit';
import type { TaxCustomerType, TaxSettings } from '@/domain/tax';
import type { DateOnly } from '@/lib/dates';

/** Строка расхода в объёме блока «Затраты заказа». */
export interface OrderExpenseRow {
  id: string;
  date: DateOnly;
  category: ExpenseCategory;
  amount: Kopecks;
  note: string | null;
}

/** Минимум полей расхода, нужный модели. */
export interface OrderExpenseLike {
  id: string;
  date: DateOnly;
  category: ExpenseCategory;
  amount: Kopecks;
  note?: string | null;
}

/** Вход модели затрат заказа: поля заказа и его строки расхода. */
export interface OrderExpensesInput {
  /** Снимок себестоимости изделий заказа (`orders.cost_snapshot`), копейки. */
  costSnapshot: Kopecks;
  /** Сохранённый итог заказа — не меняется затратами. */
  totalAmount: Kopecks;
  /** Срок выдачи — вход баланса, затратами не меняется. */
  dueDate: DateOnly;
  /** Суммы платежей — вход баланса, затратами не меняются. */
  payments: readonly { amount: Kopecks }[];
  /** Строки расхода с `order_id = заказ`. */
  expenses: readonly OrderExpenseLike[];
  /**
   * Тип клиента из **снимка** заказа (`orders.customer_type`): ставка налога
   * предварительного расчёта фиксируется на момент оформления.
   */
  customerType: TaxCustomerType;
  /** Настройки налога: режим и ставки (`useSettings()` из ЛК). */
  taxSettings: TaxSettings;
  /** Настройка `tax_in_net_profit`: вычитать ли налог из предварительной прибыли. */
  taxInNetProfit: boolean;
}

/** Результат модели: строки, итог затрат, полная себестоимость и неизменный баланс. */
export interface OrderExpensesModel {
  /** Строки расхода в стабильном порядке (по дате, затем по ID). */
  rows: OrderExpenseRow[];
  /** Итог затрат заказа, копейки. */
  expensesTotal: Kopecks;
  /** Снимок себестоимости изделий заказа, копейки. */
  itemsCost: Kopecks;
  /** Полная себестоимость: снимок + затраты заказа, копейки. */
  fullCost: Kopecks;
  /** Итог заказа — НЕ меняется затратами. */
  orderTotal: Kopecks;
  /** Оплачено по заказу — НЕ меняется затратами. */
  paid: Kopecks;
  /** Остаток к оплате — НЕ меняется затратами. */
  due: Kopecks;
  /**
   * Справочный предварительный налог со всей выручки заказа; `0` при
   * `tax_mode = none`. НЕ влияет на итог, оплаты и остаток заказа.
   */
  tax: Kopecks;
  /**
   * Предварительная чистая прибыль по заказу (`total_amount − полная
   * себестоимость − налог`); может быть отрицательной. Считается доменным
   * [`orderProfitPreview()`](../../domain/orderProfit.ts:79) — второй формулы нет.
   */
  netProfit: Kopecks;
}

/** Строки расхода: по дате, затем по ID — стабильный порядок, как в карточке. */
function sortExpenses(expenses: readonly OrderExpenseLike[]): OrderExpenseRow[] {
  return [...expenses]
    .sort((left, right) => {
      if (left.date !== right.date) return left.date < right.date ? -1 : 1;
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    })
    .map((expense) => ({
      id: expense.id,
      date: expense.date,
      category: expense.category,
      amount: expense.amount,
      note: expense.note ?? null,
    }));
}

/**
 * Считает модель блока «Затраты заказа».
 *
 * `today` — текущий день для баланса: остаток к оплате зависит от срока
 * выдачи, но не от затрат. Функция чистая и детерминированная: одинаковый
 * вход даёт одинаковый выход.
 */
export function orderExpensesModel(input: OrderExpensesInput, today: DateOnly): OrderExpensesModel {
  const rows = sortExpenses(input.expenses);
  const expensesTotal = totalExpenses(input.expenses);
  const itemsCost = Math.max(0, Math.trunc(input.costSnapshot));
  const balance = calculateOrderBalance(
    { totalAmount: input.totalAmount, dueDate: input.dueDate, payments: input.payments },
    today,
  );

  // Предварительный налог и прибыль — доменной функцией `orderProfitPreview()`,
  // которая только композирует `calculateTax()`/`calculateNetProfit()`. «Выручка»
  // расчёта — полная оплата заказа (`balance.total`), а не фактические платежи:
  // это справка «сколько кондитер заработает при полной оплате» (§3.4).
  const { tax, netProfit } = orderProfitPreview({
    totalAmount: balance.total,
    itemsCost,
    expensesTotal,
    customerType: input.customerType,
    taxSettings: input.taxSettings,
    taxInNetProfit: input.taxInNetProfit,
  });

  return {
    rows,
    expensesTotal,
    itemsCost,
    fullCost: sumKopecks([itemsCost, expensesTotal]),
    // Итог и баланс считаются только по заказу: затраты кондитера, а не
    // доплата клиента (решения №21, №29).
    orderTotal: balance.total,
    paid: balance.paid,
    due: balance.due,
    tax,
    netProfit,
  };
}

/**
 * Чистая модель формы строки расхода (этап 5, фаза 5.4, §7.2, §7.3
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Одна и та же форма обслуживает два места: блок «Затраты заказа» в карточке
 * (расход со ссылкой на заказ) и ввод общих расходов периода на экране
 * «Финансы» (без заказа). Различие — только в `orderId`, поэтому правила ввода
 * живут здесь и не дублируются между компонентами.
 *
 * Модуль не зависит ни от React, ни от БД: на вход — черновик строк, на выходе —
 * готовый вход репозитория [`CreateExpenseInput`](../data/repositories/expenses.ts:74)
 * или понятная человеку ошибка. Это делает форму тестируемой без устройства.
 *
 * Валидация **не подменяет** границу репозитория (`validation.ts`): она лишь
 * подсказывает раньше и человечнее, а последнее слово остаётся у репозитория.
 */

import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@/domain/finance';
import { parseAmountToKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import { isDateOnly, today } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

import type { CreateExpenseInput } from '@/data/repositories/expenses';

import { expenseCategoryLabel } from './financeView';

/**
 * Минимум строки расхода, нужный форме.
 *
 * Форма обслуживает и общие расходы (полный [`ExpenseView`](../data/repositories/expenses.ts:41)),
 * и затраты заказа (усечённые строки модели [`OrderExpenseRow`](orderExpenses.ts:29)).
 * Общий минимум полей снимает зависимость формы от полной модели чтения.
 */
export interface ExpenseRowLike {
  date: DateOnly;
  category: ExpenseCategory;
  amount: Kopecks;
  note: string | null;
}

/** Черновик строки расхода в виде строк — как их вводит кондитер. */
export interface ExpenseDraft {
  /** Сумма строкой: «1 250,50». Пустое поле — не ошибка до попытки сохранения. */
  amount: string;
  category: ExpenseCategory;
  /** Дата расхода `YYYY-MM-DD`; пустая строка означает «сегодня». */
  date: DateOnly | '';
  /** Заметка; пустая строка сохраняется как отсутствие заметки. */
  note: string;
}

/** Пустой черновик для добавления строки: упаковка и сегодняшний день. */
export function emptyExpenseDraft(todayDate: DateOnly = today()): ExpenseDraft {
  return { amount: '', category: 'packaging', date: todayDate, note: '' };
}

/** Черновик из существующей строки расхода — для правки. */
export function draftFromExpense(expense: ExpenseRowLike): ExpenseDraft {
  return {
    amount: (expense.amount / 100).toFixed(2).replace(/\.?0+$/, ''),
    category: expense.category,
    date: expense.date,
    note: expense.note ?? '',
  };
}

/** Приводит категорию к допустимой: неизвестное значение — «Прочее». */
export function normalizeExpenseCategory(value: string): ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(value)
    ? (value as ExpenseCategory)
    : 'other';
}

/** Результат проверки черновика: готовый вход либо человеческая ошибка. */
export interface ExpenseDraftResult {
  /** Заполнено только при успешной проверке. */
  input: CreateExpenseInput | null;
  /** Текст ошибки у поля суммы, если он есть. */
  amountError: string | null;
  /** Текст ошибки у поля даты, если он есть. */
  dateError: string | null;
}

/**
 * Проверяет черновик и собирает вход репозитория.
 *
 * Правила совпадают с границей репозитория (`createExpenseSchema`):
 *
 * - сумма — неотрицательные целые копейки; ноль допустим как «не тратил»;
 *   пустое поле — ошибка, потому что непонятно, что сохранять;
 * - дата — календарный день; пустая подставляется «сегодня», некорректная —
 *   ошибка (не молчаливая замена, иначе расход уедет не в тот период);
 * - заметка обрезается; пустая превращается в отсутствие заметки;
 * - `orderId`: заданный — затрата заказа, `null` — общий расход периода.
 *
 * Функция чистая: `todayDate` передаётся, чтобы результат был детерминирован.
 */
export function parseExpenseDraft(
  draft: ExpenseDraft,
  options: { orderId: string | null; todayDate?: DateOnly },
): ExpenseDraftResult {
  const parsedAmount = parseAmountToKopecks(draft.amount);
  let amountError: string | null = null;
  if (parsedAmount === null) amountError = 'Введите сумму числом — например, 500';
  else if (parsedAmount < 0) amountError = 'Сумма не может быть отрицательной';

  const fallbackToday = options.todayDate ?? today();
  const rawDate = draft.date === '' ? fallbackToday : draft.date;
  const dateError = isDateOnly(rawDate) ? null : 'Дата указана неверно';

  if (amountError !== null || dateError !== null) {
    return { input: null, amountError, dateError };
  }

  const note = draft.note.trim();

  return {
    input: {
      date: rawDate as DateOnly,
      category: draft.category,
      amount: parsedAmount as Kopecks,
      note: note === '' ? null : note,
      orderId: options.orderId,
    },
    amountError: null,
    dateError: null,
  };
}

/** Короткая подпись строки расхода для списка: «Упаковка · 5 декабря 2026». */
export function expenseRowSubtitle(expense: ExpenseRowLike, dateLabel: string): string {
  const category = expenseCategoryLabel(expense.category);
  return `${category} · ${dateLabel}`;
}

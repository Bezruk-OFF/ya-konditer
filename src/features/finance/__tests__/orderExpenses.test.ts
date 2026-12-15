/**
 * Тесты чистой модели блока «Затраты заказа» (этап 5, §3.2, §7.3
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Стенд — без React и БД: модель принимает уже прочитанные строки и поля
 * заказа. Проверяются строки, итог затрат и полная себестоимость, и —
 * главное — инвариант «затраты не меняют итог, оплаты и остаток заказа»
 * (решения №21, №29).
 */

import { orderExpensesModel } from '../orderExpenses';
import type { OrderExpenseLike } from '../orderExpenses';

/** Строка расхода с разумными значениями по умолчанию. */
function expense(overrides: Partial<OrderExpenseLike> & { id: string }): OrderExpenseLike {
  return {
    date: '2026-12-05',
    category: 'packaging',
    amount: 10_000,
    note: null,
    ...overrides,
  };
}

/** Заказ со снимком себестоимости и одним платежом. */
function baseInput(expenses: readonly OrderExpenseLike[], today = '2026-12-05') {
  return {
    input: {
      costSnapshot: 40_000,
      totalAmount: 100_000,
      dueDate: '2026-12-20',
      payments: [{ amount: 30_000 }],
      expenses,
    },
    today,
  };
}

describe('orderExpensesModel', () => {
  it('возвращает строки, итог затрат и полную себестоимость', () => {
    const { input, today } = baseInput([
      expense({ id: 'e2', amount: 5_000, category: 'other' }),
      expense({ id: 'e1', amount: 10_000 }),
    ]);

    const model = orderExpensesModel(input, today);

    expect(model.expensesTotal).toBe(15_000);
    expect(model.itemsCost).toBe(40_000);
    expect(model.fullCost).toBe(55_000); // 40 000 снимок + 15 000 затраты
    expect(model.rows).toHaveLength(2);
  });

  it('сортирует строки по дате, затем по ID', () => {
    const { input, today } = baseInput([
      expense({ id: 'b', date: '2026-12-10' }),
      expense({ id: 'a', date: '2026-12-01' }),
      expense({ id: 'c', date: '2026-12-01' }),
    ]);

    const model = orderExpensesModel(input, today);

    expect(model.rows.map((row) => row.id)).toEqual(['a', 'c', 'b']);
  });

  it('сохраняет заметку строки, отсутствующую — как null', () => {
    const { input, today } = baseInput([
      expense({ id: 'e1', note: 'Декор' }),
      expense({ id: 'e2' }),
    ]);

    const model = orderExpensesModel(input, today);

    expect(model.rows.find((row) => row.id === 'e1')?.note).toBe('Декор');
    expect(model.rows.find((row) => row.id === 'e2')?.note).toBeNull();
  });

  it('итог, оплаты и остаток заказа НЕ меняются от затрат', () => {
    const withoutExpenses = orderExpensesModel(baseInput([]).input, '2026-12-05');
    const withExpenses = orderExpensesModel(
      baseInput([expense({ id: 'e1', amount: 25_000 })]).input,
      '2026-12-05',
    );

    // Итог, оплачено и остаток одинаковы в обоих случаях.
    expect(withExpenses.orderTotal).toBe(withoutExpenses.orderTotal);
    expect(withExpenses.paid).toBe(withoutExpenses.paid);
    expect(withExpenses.due).toBe(withoutExpenses.due);
    expect(withExpenses.orderTotal).toBe(100_000);
    expect(withExpenses.paid).toBe(30_000);
    expect(withExpenses.due).toBe(70_000);
  });

  it('пустой список затрат даёт итог 0 и себестоимость, равную снимку', () => {
    const model = orderExpensesModel(baseInput([]).input, '2026-12-05');

    expect(model.expensesTotal).toBe(0);
    expect(model.fullCost).toBe(40_000);
  });

  it('отрицательный снимок себестоимости отсекается к нулю', () => {
    const { input, today } = baseInput([]);
    const model = orderExpensesModel({ ...input, costSnapshot: -5_000 }, today);

    expect(model.itemsCost).toBe(0);
    expect(model.fullCost).toBe(0);
  });
});

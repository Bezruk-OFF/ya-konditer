/**
 * Тесты чистой модели формы расхода (этап 5, фаза 5.4, §7.2, §7.3
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Стенд — без React и БД: проверяются разбор суммы, подстановка даты,
 * нормализация заметки и категории, а также различие между общим расходом
 * периода (`orderId = null`) и затратой заказа.
 */

import {
  draftFromExpense,
  emptyExpenseDraft,
  normalizeExpenseCategory,
  parseExpenseDraft,
  expenseRowSubtitle,
} from '../expenseDraft';

const TODAY = '2026-12-05';

describe('черновик строки расхода', () => {
  it('пустой черновик предлагает упаковку и сегодняшний день', () => {
    const draft = emptyExpenseDraft(TODAY);
    expect(draft).toEqual({ amount: '', category: 'packaging', date: TODAY, note: '' });
  });

  it('собирает черновик из существующей строки без лишних нулей', () => {
    const draft = draftFromExpense({
      date: '2026-12-01',
      category: 'rent',
      amount: 125_050,
      note: 'Аренда',
    });
    expect(draft.amount).toBe('1250.5');
    expect(draft.category).toBe('rent');
    expect(draft.note).toBe('Аренда');
  });
});

describe('категория расхода', () => {
  it('неизвестное значение приводится к «Прочее»', () => {
    expect(normalizeExpenseCategory('packaging')).toBe('packaging');
    expect(normalizeExpenseCategory('нечто')).toBe('other');
  });
});

describe('проверка черновика', () => {
  it('собирает вход общего расхода периода', () => {
    const result = parseExpenseDraft(
      { amount: '1 250,50', category: 'ads', date: TODAY, note: '  Реклама  ' },
      { orderId: null, todayDate: TODAY },
    );

    expect(result.input).toEqual({
      date: TODAY,
      category: 'ads',
      amount: 125_050,
      note: 'Реклама',
      orderId: null,
    });
    expect(result.amountError).toBeNull();
  });

  it('собирает вход затраты заказа', () => {
    const result = parseExpenseDraft(
      { amount: '500', category: 'packaging', date: TODAY, note: '' },
      { orderId: 'o1', todayDate: TODAY },
    );

    expect(result.input?.orderId).toBe('o1');
    expect(result.input?.note).toBeNull();
  });

  it('пустая дата подставляется сегодняшним днём', () => {
    const result = parseExpenseDraft(
      { amount: '500', category: 'other', date: '', note: '' },
      { orderId: null, todayDate: TODAY },
    );
    expect(result.input?.date).toBe(TODAY);
  });

  it('пустая сумма — ошибка, а не ноль', () => {
    const result = parseExpenseDraft(
      { amount: '', category: 'other', date: TODAY, note: '' },
      { orderId: null, todayDate: TODAY },
    );
    expect(result.input).toBeNull();
    expect(result.amountError).toBe('Введите сумму числом — например, 500');
  });

  it('отрицательная сумма отклоняется', () => {
    const result = parseExpenseDraft(
      { amount: '-5', category: 'other', date: TODAY, note: '' },
      { orderId: null, todayDate: TODAY },
    );
    expect(result.input).toBeNull();
    expect(result.amountError).toBe('Сумма не может быть отрицательной');
  });

  it('ноль допустим как «не тратил»', () => {
    const result = parseExpenseDraft(
      { amount: '0', category: 'other', date: TODAY, note: '' },
      { orderId: null, todayDate: TODAY },
    );
    expect(result.input?.amount).toBe(0);
  });

  it('некорректная дата отклоняется', () => {
    const result = parseExpenseDraft(
      { amount: '500', category: 'other', date: '2026-02-30', note: '' },
      { orderId: null, todayDate: TODAY },
    );
    expect(result.input).toBeNull();
    expect(result.dateError).toBe('Дата указана неверно');
  });
});

describe('подпись строки расхода', () => {
  it('склеивает категорию и дату', () => {
    const subtitle = expenseRowSubtitle(
      { date: '2026-12-05', category: 'packaging', amount: 1, note: null },
      '5 декабря 2026',
    );
    expect(subtitle).toBe('Упаковка · 5 декабря 2026');
  });
});

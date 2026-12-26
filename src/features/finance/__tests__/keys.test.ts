/**
 * Тесты ключей кэша финансов (этап 5, §7.1 `plans/STAGE-5-FINANCE.md`).
 *
 * Проверяются формат ключей, канонизация периода и — главное — правило
 * инвалидации: ключи финансов и расходов не пересекаются с ключами рецептов,
 * ингредиентов и снимков заказов, поэтому инвалидация финансов не может
 * пометить устаревшими снимки заказов.
 */

import { calendarQueryKey, ordersQueryKey, todayQueryKey } from '@/features/orders/keys';
import {
  ingredientKey,
  ingredientsListKey,
  INGREDIENTS_PREFIX,
  RECIPES_PREFIX,
  recipeProductKey,
} from '@/features/recipes/keys';

import {
  canonicalPeriod,
  EXPENSES_ORDER_PREFIX,
  EXPENSES_PREFIX,
  FINANCE_DEFAULT_TOP_LIMIT,
  FINANCE_INCOME_PREFIX,
  FINANCE_PREFIX,
  FINANCE_SERIES_PREFIX,
  FINANCE_SUMMARY_PREFIX,
  FINANCE_TOPS_PREFIX,
  financeIncomeKey,
  financeProfitSeriesKey,
  financeSeriesKey,
  financeSummaryKey,
  financeTopsKey,
  orderExpensesKey,
} from '../keys';
import { FINANCE_CACHE_PREFIXES } from '../store';

/** Период декабря 2026. */
const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };

describe('ключи финансов', () => {
  it('строит ключ сводки с периодом и базой', () => {
    expect(financeSummaryKey(DECEMBER, 'due_date')).toBe(
      'finance|summary|2026-12-01..2026-12-31|due_date',
    );
    expect(financeSummaryKey(DECEMBER, 'payment_date')).toBe(
      'finance|summary|2026-12-01..2026-12-31|payment_date',
    );
  });

  it('строит ключ ряда и топов', () => {
    expect(financeSeriesKey(DECEMBER, 'due_date')).toBe(
      'finance|series|2026-12-01..2026-12-31|due_date',
    );
    expect(financeTopsKey(DECEMBER)).toBe(
      `finance|tops|2026-12-01..2026-12-31|${FINANCE_DEFAULT_TOP_LIMIT}`,
    );
    expect(financeTopsKey(DECEMBER, 3)).toBe('finance|tops|2026-12-01..2026-12-31|3');
  });

  it('строит периодо-независимый ключ ряда «доход» (EDIT-30)', () => {
    expect(financeIncomeKey('due_date')).toBe('finance|income|due_date');
    expect(financeIncomeKey('payment_date')).toBe('finance|income|payment_date');
    // Ключ начинается с общего префикса финансов: инвалидация группы его покрывает.
    expect(financeIncomeKey('due_date').startsWith(FINANCE_PREFIX)).toBe(true);
    expect(financeIncomeKey('due_date').startsWith(FINANCE_INCOME_PREFIX)).toBe(true);
    // Разные базы → разные ключи.
    expect(financeIncomeKey('due_date')).not.toBe(financeIncomeKey('payment_date'));
  });

  it('ключ ряда «доход» НЕ содержит периода: смена периода диаграмму не перечитывает', () => {
    const key = financeIncomeKey('due_date');
    // Никакого `from..to` в ключе нет — иначе период попал бы в сигнатуру.
    expect(key.includes('..')).toBe(false);
    expect(key).not.toContain(DECEMBER.from);
    expect(key).not.toContain(DECEMBER.to);
  });

  it('строит ключ ряда прибыли под префиксом ряда, отличая его от выручки', () => {
    const profitKey = financeProfitSeriesKey(DECEMBER, 'due_date');
    expect(profitKey).toBe('finance|series|2026-12-01..2026-12-31|due_date|profit');
    expect(profitKey.startsWith(FINANCE_SERIES_PREFIX)).toBe(true);
    // Ключ прибыли не совпадает с ключом выручки при тех же периоде и базе.
    expect(profitKey).not.toBe(financeSeriesKey(DECEMBER, 'due_date'));
  });

  it('ключ прибыли включает базу и канонизирует перевёрнутый период', () => {
    expect(financeProfitSeriesKey(DECEMBER, 'due_date')).not.toBe(
      financeProfitSeriesKey(DECEMBER, 'payment_date'),
    );
    expect(financeProfitSeriesKey({ from: '2026-12-31', to: '2026-12-01' }, 'due_date')).toBe(
      financeProfitSeriesKey(DECEMBER, 'due_date'),
    );
  });

  it('строит ключ затрат заказа', () => {
    expect(orderExpensesKey('o1')).toBe('expenses|order|o1');
  });

  it('канонизация периода: одинаковые границы дают одинаковый ключ', () => {
    expect(canonicalPeriod({ from: '2026-12-01', to: '2026-12-31' })).toBe(
      '2026-12-01..2026-12-31',
    );
    // Перевёрнутый период нормализуется к тому же ключу.
    expect(canonicalPeriod({ from: '2026-12-31', to: '2026-12-01' })).toBe(
      '2026-12-01..2026-12-31',
    );
    expect(financeSummaryKey({ from: '2026-12-31', to: '2026-12-01' }, 'due_date')).toBe(
      financeSummaryKey(DECEMBER, 'due_date'),
    );
  });

  it('разные периоды и базы дают разные ключи', () => {
    expect(financeSummaryKey(DECEMBER, 'due_date')).not.toBe(
      financeSummaryKey(DECEMBER, 'payment_date'),
    );
    expect(financeSummaryKey(DECEMBER, 'due_date')).not.toBe(
      financeSummaryKey({ from: '2026-11-01', to: '2026-11-30' }, 'due_date'),
    );
  });

  it('мусорный лимит топов сворачивается к значению по умолчанию', () => {
    expect(financeTopsKey(DECEMBER, Number.NaN)).toBe(
      financeTopsKey(DECEMBER, FINANCE_DEFAULT_TOP_LIMIT),
    );
    expect(financeTopsKey(DECEMBER, -1)).toBe(financeTopsKey(DECEMBER, 0));
  });

  it('все ключи финансов лежат под своими префиксами', () => {
    expect(financeSummaryKey(DECEMBER, 'due_date').startsWith(FINANCE_SUMMARY_PREFIX)).toBe(true);
    expect(financeSeriesKey(DECEMBER, 'due_date').startsWith(FINANCE_SERIES_PREFIX)).toBe(true);
    expect(financeTopsKey(DECEMBER).startsWith(FINANCE_TOPS_PREFIX)).toBe(true);
    expect(financeIncomeKey('due_date').startsWith(FINANCE_INCOME_PREFIX)).toBe(true);
    expect(financeSummaryKey(DECEMBER, 'due_date').startsWith(FINANCE_PREFIX)).toBe(true);
    expect(orderExpensesKey('o1').startsWith(EXPENSES_ORDER_PREFIX)).toBe(true);
    expect(orderExpensesKey('o1').startsWith(EXPENSES_PREFIX)).toBe(true);
  });
});

describe('правило инвалидации: снимки заказов не инвалидируются', () => {
  const orderKeys = [
    ordersQueryKey({}),
    todayQueryKey('2026-12-05'),
    calendarQueryKey('2026-12-05'),
  ];

  const recipeKeys = [ingredientsListKey(), ingredientKey('i1'), recipeProductKey('p1')];

  it('префиксы финансов не пересекаются с ключами заказов и рецептов', () => {
    for (const key of [...orderKeys, ...recipeKeys]) {
      for (const prefix of FINANCE_CACHE_PREFIXES) {
        expect(key.startsWith(prefix)).toBe(false);
      }
    }
  });

  it('набор префиксов инвалидации — ровно финансы и расходы', () => {
    expect([...FINANCE_CACHE_PREFIXES].sort()).toEqual([FINANCE_PREFIX, EXPENSES_PREFIX].sort());
    for (const prefix of FINANCE_CACHE_PREFIXES) {
      expect(prefix.startsWith('orders|')).toBe(false);
      expect(prefix.startsWith('today|')).toBe(false);
      expect(prefix.startsWith('calendar|')).toBe(false);
      expect(prefix.startsWith(INGREDIENTS_PREFIX)).toBe(false);
      expect(prefix.startsWith(RECIPES_PREFIX)).toBe(false);
    }
  });

  // РЕВИЗИЯ 2: инвалидация при записи заказа/платеже идёт через мост и адресует
  // ровно сводку и ряд — снимки заказов этим путём помечены быть не могут.
  it('префиксы сводки и ряда моста не адресуют снимки заказов', () => {
    const bridgePrefixes = [FINANCE_SUMMARY_PREFIX, FINANCE_SERIES_PREFIX];
    for (const key of orderKeys) {
      for (const prefix of bridgePrefixes) {
        expect(key.startsWith(prefix)).toBe(false);
      }
    }
  });
});

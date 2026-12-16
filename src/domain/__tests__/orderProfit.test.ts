/**
 * Тесты предварительной «Чистой прибыли по заказу» (этап 5, мини-правка 5-3,
 * пункт 4, §3.4 `plans/STAGE-5-FIXES.md`).
 *
 * Проверяется, что функция — тонкая композиция существующих `calculateTax()` и
 * `calculateNetProfit()`, без собственной арифметики: налог со всей выручки
 * заказа, тип клиента из переданного снимка, налог вычитается только при
 * `tax_in_net_profit = true`, убыток остаётся отрицательным.
 */

import { orderProfitPreview } from '../orderProfit';
import type { OrderProfitPreviewInput } from '../orderProfit';
import type { TaxSettings } from '../tax';

/** Ставки НПД по умолчанию: физлицо — 4 %, юрлицо — 6 %. */
const NPD: TaxSettings = { mode: 'npd', rates: { individualPercent: 4, legalPercent: 6 } };
const NO_TAX: TaxSettings = { mode: 'none', rates: { individualPercent: 4, legalPercent: 6 } };

/** Вход расчёта с разумными значениями по умолчанию. */
function input(overrides: Partial<OrderProfitPreviewInput> = {}): OrderProfitPreviewInput {
  return {
    totalAmount: 100_000,
    itemsCost: 40_000,
    expensesTotal: 0,
    customerType: 'individual',
    taxSettings: NPD,
    taxInNetProfit: true,
    ...overrides,
  };
}

describe('orderProfitPreview', () => {
  it('налог > 0 только при tax_mode = npd', () => {
    expect(orderProfitPreview(input({ taxSettings: NPD })).tax).toBe(4_000); // 4 % от 100 000 ₽
    expect(orderProfitPreview(input({ taxSettings: NO_TAX })).tax).toBe(0);
  });

  it('считает налог со всей выручки заказа (4 % у физлица)', () => {
    const result = orderProfitPreview(input());

    expect(result.tax).toBe(4_000);
    // 100 000 − 40 000 − 0 − 4 000.
    expect(result.netProfit).toBe(56_000);
  });

  it('тип клиента берётся из переданного снимка: юрлицо — 6 %', () => {
    const result = orderProfitPreview(input({ customerType: 'legal' }));

    expect(result.tax).toBe(6_000);
    expect(result.netProfit).toBe(54_000);
  });

  it('при tax_mode = none налог ноль и прибыль без вычета', () => {
    const result = orderProfitPreview(input({ taxSettings: NO_TAX }));

    expect(result.tax).toBe(0);
    expect(result.netProfit).toBe(60_000);
  });

  it('tax_in_net_profit = false: налог справочно, из прибыли не вычтен', () => {
    const result = orderProfitPreview(input({ taxInNetProfit: false }));

    expect(result.tax).toBe(4_000); // налог всё равно показан
    expect(result.netProfit).toBe(60_000); // но не вычтен
  });

  it('вычитает затраты заказа вместе с себестоимостью изделий', () => {
    const result = orderProfitPreview(input({ expensesTotal: 5_000 }));

    expect(result.netProfit).toBe(51_000); // 100 000 − 40 000 − 5 000 − 4 000
  });

  it('нулевая себестоимость и затраты: прибыль = выручка − налог', () => {
    const result = orderProfitPreview(input({ itemsCost: 0, expensesTotal: 0 }));

    expect(result.netProfit).toBe(96_000); // 100 000 − 4 000
  });

  it('убыток возвращается отрицательным числом', () => {
    const result = orderProfitPreview(
      input({ itemsCost: 120_000, expensesTotal: 0, taxSettings: NO_TAX }),
    );

    expect(result.netProfit).toBe(-20_000);
  });

  it('скидка уже учтена в totalAmount и повторно не вычитается', () => {
    // totalAmount — итог заказа с учётом скидки; иных входов «скидка» у функции нет.
    const result = orderProfitPreview(
      input({ totalAmount: 90_000, taxSettings: NO_TAX, itemsCost: 40_000 }),
    );

    expect(result.netProfit).toBe(50_000); // 90 000 − 40 000
  });
});

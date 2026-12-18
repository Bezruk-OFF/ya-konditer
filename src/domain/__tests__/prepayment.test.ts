/**
 * Тесты доменного селектора подсказки предоплаты (правка №5).
 *
 * `suggestedPrepayment()` — единственная точка расчёта подсказки: в режиме
 * процентов переиспользует [`percentOfKopecks()`](../money.ts), в режиме суммы
 * возвращает фиксированные копейки. Проверяется таблица инвариантов §4.1
 * спецификации: сумма без обрезки, `0` в активном режиме выключает подсказку,
 * неполный черновик (`totalAmount = null`) даёт `null`.
 */

import { percentOfKopecks } from '../money';
import { suggestedPrepayment } from '../prepayment';
import type { PrepaymentThreshold } from '../prepayment';

/** Порог в режиме процентов. */
const byPercent = (percent: number): PrepaymentThreshold => ({
  mode: 'percent',
  percent,
  amount: 0,
});
/** Порог в режиме фиксированной суммы. */
const byAmount = (amount: number): PrepaymentThreshold => ({ mode: 'amount', percent: 0, amount });

describe('suggestedPrepayment: таблица инвариантов', () => {
  it('возвращает null, когда сумма заказа неизвестна', () => {
    expect(suggestedPrepayment(null, byPercent(50))).toBeNull();
    expect(suggestedPrepayment(null, byAmount(200_000))).toBeNull();
  });

  it('в режиме процентов с нулём выключает подсказку', () => {
    expect(suggestedPrepayment(320_007, byPercent(0))).toBeNull();
  });

  it('в режиме процентов отдаёт долю через percentOfKopecks', () => {
    // Режим переиспользует доменную функцию — вторая формула не вводится.
    expect(suggestedPrepayment(320_007, byPercent(50))).toBe(percentOfKopecks(320_007, 50));
    expect(suggestedPrepayment(320_007, byPercent(50))).toBe(160_004);
  });

  it('в режиме суммы с нулём выключает подсказку', () => {
    expect(suggestedPrepayment(320_007, byAmount(0))).toBeNull();
  });

  it('в режиме суммы отдаёт фиксированные копейки как заданы', () => {
    expect(suggestedPrepayment(320_007, byAmount(200_000))).toBe(200_000);
  });

  it('не обрезает фиксированную сумму до суммы заказа', () => {
    // Настройка больше итога — осознанный выбор, а не ошибка формы: переплата
    // в мастере поддерживается и показывается отдельно.
    expect(suggestedPrepayment(100_000, byAmount(250_000))).toBe(250_000);
  });

  it('игнорирует значение неактивного режима', () => {
    // В режиме процентов поле `amount` не влияет на результат.
    expect(suggestedPrepayment(320_007, { mode: 'percent', percent: 50, amount: 999_999 })).toBe(
      160_004,
    );
    // В режиме суммы поле `percent` не влияет на результат.
    expect(suggestedPrepayment(320_007, { mode: 'amount', percent: 50, amount: 200_000 })).toBe(
      200_000,
    );
  });
});

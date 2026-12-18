/**
 * Подсказка предоплаты (правка №5).
 *
 * Тонкий доменный модуль без React и БД по образцу
 * [`orderProfit.ts`](orderProfit.ts). Единственная точка расчёта подсказки
 * предоплаты: в режиме процентов она переиспользует
 * [`percentOfKopecks()`](money.ts), в режиме суммы возвращает фиксированные
 * копейки. Собственной арифметики процентов здесь нет — принцип «одна формула
 * на понятие».
 */

import type { PrepaymentThresholdMode } from '@/data/schema';

import { percentOfKopecks } from './money';
import type { Kopecks } from './money';

/** Порог предоплаты в активном режиме: проценты или фиксированные копейки. */
export interface PrepaymentThreshold {
  mode: PrepaymentThresholdMode;
  /** Целые проценты 0..100; применяется при `mode = percent`. */
  percent: number;
  /** Фиксированная сумма в копейках `≥ 0`; применяется при `mode = amount`. */
  amount: Kopecks;
}

/**
 * Подсказка предоплаты для суммы заказа: процент от суммы либо фиксированная
 * сумма. Возвращает `null`, когда подсказка выключена (значение активного
 * режима равно `0`) или сумма заказа неизвестна.
 *
 * Фиксированная сумма показывается как задана — без обрезки до суммы заказа:
 * мастер уже допускает предоплату больше итога (переплата показывается
 * отдельно), а обрезка скрыла бы намерение кондитера «взять N ₽».
 */
export function suggestedPrepayment(
  totalAmount: Kopecks | null,
  threshold: PrepaymentThreshold,
): Kopecks | null {
  if (totalAmount === null) return null;
  if (threshold.mode === 'amount') return threshold.amount > 0 ? threshold.amount : null;
  return threshold.percent > 0 ? percentOfKopecks(totalAmount, threshold.percent) : null;
}

/**
 * Юнит-тесты себестоимости изделия (§8 `plans/STAGE-4-RECIPES.md`).
 *
 * Проверяются отход, округление один раз на строку, труд и деление на выход
 * рецепта, а также рекомендуемая цена по целевой марже. Упаковка в себестоимость
 * изделия НЕ входит — это индивидуальная затрата заказа (фаза 5.0).
 * Тесты без устройства — модуль чистый.
 */

import {
  batchIngredientsCost,
  ingredientLineCost,
  recipeCost,
  recommendedPriceForMargin,
  unitProductCost,
} from '@/domain/cost';
import type { RecipeCostItem } from '@/domain/cost';

const NO_OPTIONS = { laborRatePerHour: 0 };

describe('ingredientLineCost', () => {
  it('без отхода: количество × цена', () => {
    expect(ingredientLineCost({ qtyInBaseUnits: 200, baseUnitPrice: 10, wastePct: 0 })).toBe(2000);
  });

  it('отход 50 % и 100 %', () => {
    expect(ingredientLineCost({ qtyInBaseUnits: 200, baseUnitPrice: 10, wastePct: 50 })).toBe(3000);
    expect(ingredientLineCost({ qtyInBaseUnits: 200, baseUnitPrice: 10, wastePct: 100 })).toBe(
      4000,
    );
  });

  it('округляет один раз на строку', () => {
    // 3 × 333 × 1.1 = 1098.9 → 1099.
    expect(ingredientLineCost({ qtyInBaseUnits: 3, baseUnitPrice: 333, wastePct: 10 })).toBe(1099);
  });

  it('некорректный вход даёт ноль строки', () => {
    expect(ingredientLineCost({ qtyInBaseUnits: -1, baseUnitPrice: 10, wastePct: 0 })).toBe(0);
    expect(ingredientLineCost({ qtyInBaseUnits: 1, baseUnitPrice: -1, wastePct: 0 })).toBe(0);
  });
});

describe('batchIngredientsCost', () => {
  it('суммирует округлённые строки', () => {
    const items: RecipeCostItem[] = [
      { qtyInBaseUnits: 200, baseUnitPrice: 10, wastePct: 0 },
      { qtyInBaseUnits: 100, baseUnitPrice: 5, wastePct: 0 },
    ];
    expect(batchIngredientsCost(items)).toBe(2500);
  });

  it('округляет каждую строку до сложения, а не сумму', () => {
    // Две строки по 0,5 × 1 коп = 0,5 коп. Округление на строке даёт 1 + 1 = 2,
    // округление суммы дало бы 1. Именно первое правило — источник совпадения
    // авто-расчёта и снимка заказа копейка в копейку.
    const items: RecipeCostItem[] = [
      { qtyInBaseUnits: 0.5, baseUnitPrice: 1, wastePct: 0 },
      { qtyInBaseUnits: 0.5, baseUnitPrice: 1, wastePct: 0 },
    ];
    expect(batchIngredientsCost(items)).toBe(2);
  });

  it('пустой список даёт ноль', () => {
    expect(batchIngredientsCost([])).toBe(0);
  });
});

describe('recipeCost', () => {
  const items: RecipeCostItem[] = [{ qtyInBaseUnits: 200, baseUnitPrice: 10, wastePct: 0 }];

  it('упаковка в себестоимость не входит: батч = ингредиенты + труд', () => {
    const cost = recipeCost({ laborMinutes: 0, yieldQty: 1 }, items, NO_OPTIONS);
    expect(cost.ingredientsCost).toBe(2000);
    expect(cost.laborCost).toBe(0);
    expect(cost.batchCost).toBe(2000);
    expect(cost).not.toHaveProperty('packagingCost');
  });

  it('труд с нулевой и ненулевой ставкой', () => {
    const zero = recipeCost({ laborMinutes: 60, yieldQty: 1 }, items, NO_OPTIONS);
    expect(zero.laborCost).toBe(0);

    // 60000 коп/час × 30 мин / 60 = 30000 коп.
    const paid = recipeCost({ laborMinutes: 30, yieldQty: 1 }, items, {
      laborRatePerHour: 60_000,
    });
    expect(paid.laborCost).toBe(30_000);
    expect(paid.batchCost).toBe(32_000);
  });

  it('делит батч на выход рецепта, в том числе дробный', () => {
    const cost = recipeCost(
      { laborMinutes: 0, yieldQty: 12 },
      [{ qtyInBaseUnits: 1200, baseUnitPrice: 10, wastePct: 0 }],
      NO_OPTIONS,
    );
    // Батч 12000 / 12 = 1000.
    expect(cost.unitCost).toBe(1000);
  });

  it('дробный выход делит и ингредиенты, и труд', () => {
    const cost = recipeCost(
      { laborMinutes: 12, yieldQty: 2.5 },
      [{ qtyInBaseUnits: 500, baseUnitPrice: 4, wastePct: 0 }],
      { laborRatePerHour: 60_000 },
    );
    // Ингредиенты 2000 + труд (60000 × 12 / 60 = 12000) = 14000.
    expect(cost.ingredientsCost).toBe(2000);
    expect(cost.laborCost).toBe(12_000);
    expect(cost.batchCost).toBe(14_000);
    // 14000 / 2.5 = 5600.
    expect(cost.unitCost).toBe(5600);
  });

  it('разложение батча суммируется в batchCost', () => {
    const cost = recipeCost(
      { laborMinutes: 30, yieldQty: 4 },
      [
        { qtyInBaseUnits: 200, baseUnitPrice: 10, wastePct: 0 },
        { qtyInBaseUnits: 100, baseUnitPrice: 5, wastePct: 100 },
      ],
      { laborRatePerHour: 60_000 },
    );

    expect(cost.batchCost).toBe(cost.ingredientsCost + cost.laborCost);
  });

  it('границы yieldQty: ноль и отрицательный дают unitCost 0 без падения', () => {
    const zeroYield = recipeCost({ laborMinutes: 0, yieldQty: 0 }, items, NO_OPTIONS);
    expect(zeroYield.unitCost).toBe(0);

    const negativeYield = recipeCost({ laborMinutes: 0, yieldQty: -3 }, items, NO_OPTIONS);
    expect(negativeYield.unitCost).toBe(0);
  });

  it('некорректный труд сворачивается к нулю', () => {
    const cost = recipeCost({ laborMinutes: Number.NaN, yieldQty: 1 }, items, {
      laborRatePerHour: 60_000,
    });
    expect(cost.laborCost).toBe(0);
    expect(cost.batchCost).toBe(2000);
  });
});

describe('unitProductCost', () => {
  it('не делит на ноль', () => {
    expect(unitProductCost(1000, 0)).toBe(0);
    expect(unitProductCost(1000, 0.5)).toBe(2000);
  });

  it('округляет один раз через unitPriceKopecks', () => {
    // 1000 / 3 = 333,33 → 333.
    expect(unitProductCost(1000, 3)).toBe(333);
    // 1001 / 3 = 333,67 → 334.
    expect(unitProductCost(1001, 3)).toBe(334);
  });

  it('отрицательный выход даёт ноль', () => {
    expect(unitProductCost(1000, -2)).toBe(0);
  });

  it('ноль батча даёт ноль независимо от выхода', () => {
    expect(unitProductCost(0, 12)).toBe(0);
  });
});

describe('recommendedPriceForMargin', () => {
  it('при нулевой марже равна себестоимости', () => {
    expect(recommendedPriceForMargin(1000, 0)).toBe(1000);
  });

  it('нулевая себестоимость даёт нулевую цену', () => {
    expect(recommendedPriceForMargin(0, 30)).toBe(0);
  });

  it('округляет вверх, чтобы цель не была недобрана', () => {
    // 1000 / (1 − 0.3) = 1428.57 → 1429.
    expect(recommendedPriceForMargin(1000, 30)).toBe(1429);
    // 100 / (1 − 0.3) = 142,85… → 143.
    expect(recommendedPriceForMargin(100, 30)).toBe(143);
  });

  it('цена всегда покрывает себестоимость и целевую маржу', () => {
    const unitCost = 333;
    const price = recommendedPriceForMargin(unitCost, 30)!;

    expect(price).not.toBeNull();
    expect(price).toBeGreaterThanOrEqual(unitCost);
    // Реальная маржинальность не ниже целевой (округление вверх).
    expect((price - unitCost) / price).toBeGreaterThanOrEqual(0.3);
  });

  it('маржа 0..99 задана; 99 % даёт высокую цену', () => {
    expect(recommendedPriceForMargin(1000, 50)).toBe(2000);
    expect(recommendedPriceForMargin(1000, 99)).toBe(100_000);
  });

  it('отсекает некорректную цель', () => {
    expect(recommendedPriceForMargin(1000, 100)).toBeNull();
    expect(recommendedPriceForMargin(1000, -1)).toBeNull();
    expect(recommendedPriceForMargin(1000, Number.NaN)).toBeNull();
    expect(recommendedPriceForMargin(-1, 30)).toBeNull();
    expect(recommendedPriceForMargin(Number.NaN, 30)).toBeNull();
  });
});

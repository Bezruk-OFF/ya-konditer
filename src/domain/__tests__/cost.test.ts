/**
 * Юнит-тесты себестоимости изделия (§8 `plans/STAGE-4-RECIPES.md`).
 *
 * Проверяются отход, округление один раз на строку, труд и деление на выход
 * рецепта, а также рекомендуемая цена по целевой марже. Упаковка в себестоимость
 * изделия НЕ входит — это индивидуальная затрата заказа (фаза 5.0).
 *
 * Формула строки пересмотрена правкой №1 EDIT-6
 * (`plans/EDIT-6-COST-PRECISION.md`): стоимость считается из пары «цена/размер
 * упаковки» с единственным округлением на строку. Тесты без устройства —
 * модуль чистый.
 */

import {
  batchIngredientsCost,
  ingredientLineCost,
  packLineKopecks,
  recipeCost,
  recommendedPriceForMargin,
  unitCostForUnit,
  unitProductCost,
} from '@/domain/cost';
import type { RecipeCostItem } from '@/domain/cost';

const NO_OPTIONS = { laborRatePerHour: 0 };

/**
 * Приводит прежнюю запись «цена за единицу» к паре с размером упаковки 1:
 * для `packSize = 1` формула строки совпадает с прежним поведением, поэтому
 * старые кейсы сохраняются без пересчёта ожиданий.
 */
function line(packPrice: number, qtyInBaseUnits: number, wastePct: number): RecipeCostItem {
  return { qtyInBaseUnits, packPrice, packSize: 1, wastePct };
}

describe('ingredientLineCost', () => {
  it('без отхода: pack_price × qty / pack_size', () => {
    expect(
      ingredientLineCost({ qtyInBaseUnits: 200, packPrice: 10, packSize: 1, wastePct: 0 }),
    ).toBe(2000);
  });

  it('отход 50 % и 100 %', () => {
    expect(
      ingredientLineCost({ qtyInBaseUnits: 200, packPrice: 10, packSize: 1, wastePct: 50 }),
    ).toBe(3000);
    expect(
      ingredientLineCost({ qtyInBaseUnits: 200, packPrice: 10, packSize: 1, wastePct: 100 }),
    ).toBe(4000);
  });

  it('округляет один раз на строку', () => {
    // 3 × 333 × 1.1 = 1098.9 → 1099.
    expect(
      ingredientLineCost({ qtyInBaseUnits: 3, packPrice: 333, packSize: 1, wastePct: 10 }),
    ).toBe(1099);
  });

  it('небезопасный вход даёт ноль строки', () => {
    expect(
      ingredientLineCost({ qtyInBaseUnits: -1, packPrice: 10, packSize: 1, wastePct: 0 }),
    ).toBe(0);
    expect(ingredientLineCost({ qtyInBaseUnits: 1, packPrice: -1, packSize: 1, wastePct: 0 })).toBe(
      0,
    );
  });

  it('packSize <= 0 даёт ноль строки (деление на ноль недопустимо)', () => {
    expect(
      ingredientLineCost({ qtyInBaseUnits: 100, packPrice: 10_00, packSize: 0, wastePct: 0 }),
    ).toBe(0);
    expect(
      ingredientLineCost({ qtyInBaseUnits: 100, packPrice: 10_00, packSize: -5, wastePct: 0 }),
    ).toBe(0);
    expect(
      ingredientLineCost({
        qtyInBaseUnits: 100,
        packPrice: 10_00,
        packSize: Number.NaN,
        wastePct: 0,
      }),
    ).toBe(0);
  });

  it('считает из пары без промежуточной цены за единицу', () => {
    // Мука 105 ₽/кг (10500 коп за 1000 г), 900 г: round(10500 × 900 / 1000) = 9450.
    // Прежняя формула через округлённую цену за грамм (11 коп) дала бы 9900.
    expect(
      ingredientLineCost({ qtyInBaseUnits: 900, packPrice: 10500, packSize: 1000, wastePct: 0 }),
    ).toBe(9450);
  });
});

describe('packLineKopecks', () => {
  it('совпадает с ingredientLineCost на той же паре', () => {
    expect(packLineKopecks(10500, 1000, 900, 0)).toBe(9450);
    expect(packLineKopecks(700, 15, 5, 0)).toBe(233);
    expect(packLineKopecks(10, 1, 200, 10)).toBe(2200);
  });
});

describe('batchIngredientsCost', () => {
  it('суммирует округлённые строки', () => {
    const items: RecipeCostItem[] = [line(10, 200, 0), line(5, 100, 0)];
    expect(batchIngredientsCost(items)).toBe(2500);
  });

  it('округляет каждую строку до сложения, а не сумму', () => {
    // Две строки по 0,5 × 1 коп = 0,5 коп. Округление на строке даёт 1 + 1 = 2,
    // округление суммы дало бы 1. Именно первое правило — источник совпадения
    // авто-расчёта и снимка заказа копейка в копейку.
    const items: RecipeCostItem[] = [line(1, 0.5, 0), line(1, 0.5, 0)];
    expect(batchIngredientsCost(items)).toBe(2);
  });

  it('пустой список даёт ноль', () => {
    expect(batchIngredientsCost([])).toBe(0);
  });
});

describe('recipeCost', () => {
  const items: RecipeCostItem[] = [line(10, 200, 0)];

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
    const cost = recipeCost({ laborMinutes: 0, yieldQty: 12 }, [line(10, 1200, 0)], NO_OPTIONS);
    // Батч 12000 / 12 = 1000.
    expect(cost.unitCost).toBe(1000);
  });

  it('дробный выход делит и ингредиенты, и труд', () => {
    const cost = recipeCost({ laborMinutes: 12, yieldQty: 2.5 }, [line(4, 500, 0)], {
      laborRatePerHour: 60_000,
    });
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
      [line(10, 200, 0), line(5, 100, 100)],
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

describe('unitCostForUnit (правка №4 EDIT-26)', () => {
  // Приёмочный пример §7: рецепт 1000 г, батч 25200 коп (252 ₽).
  const YIELD_QTY = 1000;
  const YIELD_UNIT = 'g' as const;
  const BATCH_COST = 25200;

  it('приводит выход рецепта к единице позиции', () => {
    // 1000 г → 1 кг: 25200 / 1 = 25200 (252 ₽ за кг).
    expect(unitCostForUnit(BATCH_COST, YIELD_QTY, YIELD_UNIT, 'kg')).toBe(25200);
    // 1000 г → 1000 г: 25200 / 1000 = 25 (0,25 ₽ за г).
    expect(unitCostForUnit(BATCH_COST, YIELD_QTY, YIELD_UNIT, 'g')).toBe(25);
  });

  it('единицы г и кг согласованы: unitCost(кг) = unitCost(г) × 1000', () => {
    // Значение без остатка деления: тождество выполняется копейка в копейку.
    const perGram = unitCostForUnit(25000, YIELD_QTY, YIELD_UNIT, 'g')!;
    const perKilo = unitCostForUnit(25000, YIELD_QTY, YIELD_UNIT, 'kg')!;
    expect(perGram).toBe(25);
    expect(perKilo).toBe(25000);
    expect(perKilo).toBe(perGram * 1000);
  });

  it('при остатке деления единицы согласованы в пределах одного округления', () => {
    // 25200 / 1000 = 25,2 → 25 за г; за кг — 25200. Тождество ×1000 приблизительное:
    // расхождение равно остатку округления на мелкой единице (25000 vs 25200).
    const perGram = unitCostForUnit(BATCH_COST, YIELD_QTY, YIELD_UNIT, 'g')!;
    const perKilo = unitCostForUnit(BATCH_COST, YIELD_QTY, YIELD_UNIT, 'kg')!;
    expect(perGram).toBe(25);
    expect(perKilo).toBe(25200);
    // Ошибка меньше цены одной мелкой единицы — не «похожее» число, а округление.
    expect(Math.abs(perKilo - perGram * 1000)).toBeLessThan(1000);
  });

  it('несовместимая единица даёт null, а не «похожее» число', () => {
    // Штуки несовместимы с массой выхода рецепта.
    expect(unitCostForUnit(BATCH_COST, YIELD_QTY, YIELD_UNIT, 'pcs')).toBeNull();
    // Масса несовместима с объёмом.
    expect(unitCostForUnit(BATCH_COST, YIELD_QTY, 'l', 'kg')).toBeNull();
  });

  it('при совпадении единиц совпадает с unitProductCost', () => {
    const expected = unitProductCost(BATCH_COST, YIELD_QTY);
    expect(unitCostForUnit(BATCH_COST, YIELD_QTY, YIELD_UNIT, YIELD_UNIT)).toBe(expected);
    expect(unitCostForUnit(BATCH_COST, 12, 'pcs', 'pcs')).toBe(unitProductCost(BATCH_COST, 12));
  });

  it('нулевой/отрицательный/нечисловой вход даёт null', () => {
    expect(unitCostForUnit(BATCH_COST, 0, YIELD_UNIT, 'g')).toBeNull();
    expect(unitCostForUnit(BATCH_COST, -1000, YIELD_UNIT, 'g')).toBeNull();
    expect(unitCostForUnit(BATCH_COST, Number.NaN, YIELD_UNIT, 'g')).toBeNull();
    expect(unitCostForUnit(-1, YIELD_QTY, YIELD_UNIT, 'g')).toBeNull();
    expect(unitCostForUnit(Number.NaN, YIELD_QTY, YIELD_UNIT, 'g')).toBeNull();
  });

  it('пересчёт объёма: 2000 мл при батче 30000 → 15 за мл, 15000 за л', () => {
    expect(unitCostForUnit(30000, 2000, 'ml', 'ml')).toBe(15);
    expect(unitCostForUnit(30000, 2000, 'ml', 'l')).toBe(15000);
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

describe('приёмочный пример (правка №1 EDIT-6, §3.6)', () => {
  /** Рецепт: выход 1, труд 0 — себестоимость единицы равна сумме строк. */
  const ITEMS: RecipeCostItem[] = [
    // Мука 105 ₽/кг × 900 г.
    { qtyInBaseUnits: 900, packPrice: 10500, packSize: 1000, wastePct: 0 },
    // Ванилин 7 ₽/15 г × 5 г.
    { qtyInBaseUnits: 5, packPrice: 700, packSize: 15, wastePct: 0 },
    // Молоко 92 ₽/л × 400 мл.
    { qtyInBaseUnits: 400, packPrice: 9200, packSize: 1000, wastePct: 0 },
    // Уксус 27 ₽/200 мл × 4 мл.
    { qtyInBaseUnits: 4, packPrice: 2700, packSize: 200, wastePct: 0 },
    // Яйцо 115 ₽/10 шт × 3 шт.
    { qtyInBaseUnits: 3, packPrice: 11500, packSize: 10, wastePct: 0 },
  ];

  it('строки складываются в 16867 коп = 168,67 ₽', () => {
    expect(ingredientLineCost(ITEMS[0]!)).toBe(9450); // мука: прежний код дал бы 9900 (99 ₽)
    expect(ingredientLineCost(ITEMS[1]!)).toBe(233);
    expect(ingredientLineCost(ITEMS[2]!)).toBe(3680);
    expect(ingredientLineCost(ITEMS[3]!)).toBe(54);
    expect(ingredientLineCost(ITEMS[4]!)).toBe(3450);

    const cost = recipeCost({ laborMinutes: 0, yieldQty: 1 }, ITEMS, NO_OPTIONS);
    expect(cost.ingredientsCost).toBe(16867);
    expect(cost.unitCost).toBe(16867);
  });
});

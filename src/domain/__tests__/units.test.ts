/**
 * Юнит-тесты единиц измерения (§8 `plans/STAGE-4-RECIPES.md`).
 *
 * Проверяются границы: пересчёт внутри измерения, несовместимые величины
 * дают `null`, некорректный вход отсекается. Тесты без устройства — модуль
 * чистый.
 */

import {
  areUnitsCompatible,
  baseUnitOf,
  baseUnitPriceKopecks,
  convertQuantity,
  displayUnit,
  isUnit,
  toBaseUnits,
  unitDimension,
} from '@/domain/units';

describe('unitDimension', () => {
  it('относит единицы к массе, объёму и штукам', () => {
    expect(unitDimension('g')).toBe('mass');
    expect(unitDimension('kg')).toBe('mass');
    expect(unitDimension('ml')).toBe('volume');
    expect(unitDimension('l')).toBe('volume');
    expect(unitDimension('pcs')).toBe('pieces');
  });

  it('даёт базовую единицу измерения', () => {
    expect(baseUnitOf('kg')).toBe('g');
    expect(baseUnitOf('l')).toBe('ml');
    expect(baseUnitOf('pcs')).toBe('pcs');
  });
});

describe('areUnitsCompatible', () => {
  it('совмещает единицы одного измерения', () => {
    expect(areUnitsCompatible('g', 'kg')).toBe(true);
    expect(areUnitsCompatible('ml', 'l')).toBe(true);
    expect(areUnitsCompatible('pcs', 'pcs')).toBe(true);
  });

  it('различает несовместимые величины', () => {
    expect(areUnitsCompatible('kg', 'ml')).toBe(false);
    expect(areUnitsCompatible('pcs', 'g')).toBe(false);
    expect(areUnitsCompatible('l', 'pcs')).toBe(false);
  });
});

describe('toBaseUnits', () => {
  it('приводит к базовой единице измерения', () => {
    expect(toBaseUnits(1.5, 'kg')).toBe(1500);
    expect(toBaseUnits(2, 'l')).toBe(2000);
    expect(toBaseUnits(3, 'pcs')).toBe(3);
  });

  it('базовые единицы имеют коэффициент 1', () => {
    expect(toBaseUnits(250, 'g')).toBe(250);
    expect(toBaseUnits(250, 'ml')).toBe(250);
    expect(toBaseUnits(7, 'pcs')).toBe(7);
  });

  it('нулевое количество остаётся нулём', () => {
    expect(toBaseUnits(0, 'kg')).toBe(0);
    expect(toBaseUnits(0, 'pcs')).toBe(0);
  });

  it('отсекает некорректное количество', () => {
    expect(toBaseUnits(-1, 'g')).toBe(0);
    expect(toBaseUnits(Number.NaN, 'g')).toBe(0);
    expect(toBaseUnits(Number.POSITIVE_INFINITY, 'kg')).toBe(0);
  });
});

describe('convertQuantity', () => {
  it('пересчитывает внутри измерения', () => {
    expect(convertQuantity(1000, 'g', 'kg')).toBe(1);
    expect(convertQuantity(1, 'l', 'ml')).toBe(1000);
    expect(convertQuantity(1.5, 'kg', 'g')).toBe(1500);
    expect(convertQuantity(250, 'ml', 'l')).toBe(0.25);
    expect(convertQuantity(4, 'pcs', 'pcs')).toBe(4);
  });

  it('несовместимые величины дают null', () => {
    expect(convertQuantity(1, 'kg', 'ml')).toBeNull();
    expect(convertQuantity(1, 'pcs', 'g')).toBeNull();
  });

  it('нулевое и отрицательное количество', () => {
    expect(convertQuantity(0, 'g', 'kg')).toBe(0);
    expect(convertQuantity(-1, 'g', 'kg')).toBeNull();
    expect(convertQuantity(Number.NaN, 'g', 'kg')).toBeNull();
  });

  it('согласованность базы пересчёта выхода рецепта (правка №4 EDIT-26)', () => {
    // Именно эти два пересчёта дают приёмочные значения себестоимости:
    // 1000 г → 1 кг (÷1000) и 1000 г → 1000 г (как есть).
    expect(convertQuantity(1000, 'g', 'kg')).toBe(1);
    expect(convertQuantity(1000, 'g', 'g')).toBe(1000);
  });
});

describe('baseUnitPriceKopecks', () => {
  it('делит с округлением один раз', () => {
    expect(baseUnitPriceKopecks(100_00, 1000)).toBe(10);
    // 10 ₽ за 3 шт → 333 копейки (округление вниз).
    expect(baseUnitPriceKopecks(10_00, 3)).toBe(333);
    // 101 копейка за 3 шт → 33,67 → 34 копейки (округление вверх).
    expect(baseUnitPriceKopecks(101, 3)).toBe(34);
  });

  it('дробная и крупная фасовка', () => {
    // 0,5 кг за 250 ₽ → 25000 коп / 500 г = 50 коп за грамм.
    expect(baseUnitPriceKopecks(250_00, 500)).toBe(50);
    expect(baseUnitPriceKopecks(1_00, 0.5)).toBe(200);
  });

  it('нулевая цена даёт ноль', () => {
    expect(baseUnitPriceKopecks(0, 1000)).toBe(0);
  });

  it('нулевая или отрицательная фасовка отсекается', () => {
    expect(baseUnitPriceKopecks(100_00, 0)).toBe(0);
    expect(baseUnitPriceKopecks(100_00, -5)).toBe(0);
    expect(baseUnitPriceKopecks(100_00, Number.NaN)).toBe(0);
  });

  it('отрицательная цена отсекается', () => {
    expect(baseUnitPriceKopecks(-1, 1000)).toBe(0);
  });
});

describe('isUnit', () => {
  it('принимает известные единицы и отвергает прочее', () => {
    expect(isUnit('kg')).toBe(true);
    expect(isUnit('t')).toBe(false);
    expect(isUnit(42)).toBe(false);
  });
});

/**
 * Правка №3 (EDIT-31), §2, п. 2: единица отображения — единственная точка
 * нормализации `г/кг → кг`, `мл/л → л`, `шт → шт`; пересчёт — существующим
 * `convertQuantity`, второй таблицы коэффициентов не создаётся.
 */
describe('displayUnit (EDIT-31)', () => {
  it('нормализует массу к кг, объём к л, штуки оставляет шт', () => {
    expect(displayUnit('g')).toBe('kg');
    expect(displayUnit('kg')).toBe('kg');
    expect(displayUnit('ml')).toBe('l');
    expect(displayUnit('l')).toBe('l');
    expect(displayUnit('pcs')).toBe('pcs');
  });

  it('пересчёт через существующий convertQuantity даёт приёмочные значения', () => {
    expect(convertQuantity(200, 'g', displayUnit('g'))).toBe(0.2);
    expect(convertQuantity(500, 'ml', displayUnit('ml'))).toBe(0.5);
    expect(convertQuantity(3, 'pcs', displayUnit('pcs'))).toBe(3);
    // Уже крупные единицы не меняются.
    expect(convertQuantity(1.5, 'kg', displayUnit('kg'))).toBe(1.5);
    expect(convertQuantity(2, 'l', displayUnit('l'))).toBe(2);
  });
});

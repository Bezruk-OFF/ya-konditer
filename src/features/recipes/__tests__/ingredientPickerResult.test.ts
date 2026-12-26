/**
 * Тесты одноразового результата создания ингредиента из пикера (правка EDIT-35 §5).
 *
 * Модуль React-независим: проверяются чистые функции — преобразование
 * `IngredientView → IngredientOption` (единственная точка отображения) и
 * одноразовость pending-результата (положил → забрал → повторно пусто).
 */

import type { IngredientView } from '@/data/repositories/ingredients';

import {
  consumePendingIngredientPick,
  setPendingIngredientPick,
  toIngredientOption,
} from '../ingredientPickerResult';

const ingredient: IngredientView = {
  id: 'i1',
  name: 'Мука пшеничная',
  unit: 'g',
  packPrice: 11000,
  packSize: 1000,
  baseUnitPrice: 11,
  supplier: 'Магазин у дома',
  archived: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('toIngredientOption', () => {
  it('переносит поля варианта без искажений', () => {
    expect(toIngredientOption(ingredient)).toEqual({
      id: 'i1',
      name: 'Мука пшеничная',
      unit: 'g',
      baseUnitPrice: 11,
      packPrice: 11000,
      packSize: 1000,
    });
  });

  it('отбрасывает поля справочника, которых нет в варианте', () => {
    const option = toIngredientOption(ingredient);
    expect(Object.keys(option).sort()).toEqual(
      ['baseUnitPrice', 'id', 'name', 'packPrice', 'packSize', 'unit'].sort(),
    );
  });
});

describe('pending-результат подстановки', () => {
  it('возвращает тот же вариант и очищает его после первого чтения', () => {
    const option = toIngredientOption(ingredient);
    setPendingIngredientPick(option);

    expect(consumePendingIngredientPick()).toEqual(option);
    expect(consumePendingIngredientPick()).toBeNull();
  });

  it('без предварительной записи возвращает null', () => {
    expect(consumePendingIngredientPick()).toBeNull();
  });
});

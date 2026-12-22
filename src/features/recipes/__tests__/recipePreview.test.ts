/**
 * Тесты предпросмотра себестоимости в редакторе рецепта (§5
 * `plans/EDIT-6-COST-PRECISION.md`).
 *
 * Проверяется, что `draftItemLineCost`/`draftCostItems` считают строку из
 * ПАРЫ «цена/размер упаковки» (а не из производной цены за единицу) и что
 * неполная строка (`packPrice === null` или `packSize === null`) даёт `null`.
 * Модуль чистый — тесты без устройства.
 */

import { emptyRecipeDraft } from '@/features/recipes/recipeDraft';
import type { RecipeItemDraft } from '@/features/recipes/recipeDraft';
import { draftCostItems, draftItemLineCost } from '@/features/recipes/recipePreview';

/** Строка черновика с заданной парой цены/размера. */
function item(patch: Partial<RecipeItemDraft>): RecipeItemDraft {
  return {
    key: 'k',
    ingredientId: 'flour',
    ingredientName: 'Мука',
    ingredientUnit: 'g',
    packPrice: 10500,
    packSize: 1000,
    qty: '900',
    unit: 'g',
    wastePct: '',
    ...patch,
  };
}

describe('draftItemLineCost', () => {
  it('считает из пары без промежуточной цены за единицу', () => {
    // Мука 105 ₽/кг × 900 г: round(10500 × 900 / 1000) = 9450.
    expect(draftItemLineCost(item({}))).toBe(9450);
  });

  it('null, когда цена упаковки неизвестна', () => {
    expect(draftItemLineCost(item({ packPrice: null }))).toBeNull();
  });

  it('null, когда размер упаковки неизвестен', () => {
    expect(draftItemLineCost(item({ packSize: null }))).toBeNull();
  });

  it('null при несовместимой единице строки', () => {
    expect(draftItemLineCost(item({ unit: 'ml' }))).toBeNull();
  });

  it('null при пустом количестве', () => {
    expect(draftItemLineCost(item({ qty: '' }))).toBeNull();
  });
});

describe('draftCostItems', () => {
  it('собирает пару цены/размера в строки расчёта', () => {
    const rows = draftCostItems([item({})]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ qtyInBaseUnits: 900, packPrice: 10500, packSize: 1000 });
  });

  it('пропускает строки без заполненной пары', () => {
    expect(draftCostItems([item({ packPrice: null })])).toEqual([]);
    expect(draftCostItems([item({ packSize: null })])).toEqual([]);
  });

  it('на пустом черновике даёт пустой список', () => {
    expect(draftCostItems(emptyRecipeDraft().items)).toEqual([]);
  });
});

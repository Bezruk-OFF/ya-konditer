/**
 * Обвязка доменного расчёта себестоимости для репозиториев этапа 4.
 *
 * Единственная формула себестоимости живёт в [`src/domain/cost.ts`](../../domain/cost.ts:1);
 * здесь — только приведение строк БД и настроек к её входу. Так редактор рецепта,
 * `priceImpact`, `costForProduct` и снимок заказа считают по одной и той же
 * функции, а не по «похожим» формулам (`plans/STAGE-4-RECIPES.md` §3.1, §9).
 *
 * Количество приводится к базовой единице измерения ингредиента доменной
 * [`toBaseUnits()`](../../domain/units.ts:1): `kg`/`g` дают граммы, `l`/`ml` —
 * миллилитры, `pcs` остаются штуками. Совместимость единицы строки с единицей
 * ингредиента проверяется на границе записи (`recipes.ts`), поэтому здесь
 * пересчёт уже корректен.
 */

import { ingredientLineCost, recipeCost } from '@/domain/cost';
import type { RecipeCost } from '@/domain/cost';
import { toBaseUnits } from '@/domain/units';
import type { Unit } from '@/domain/units';

import type { SettingsRepository } from '../settings';

/** Настройки, участвующие в себестоимости (§3.1): ставка труда и упаковка. */
export interface CostOptions {
  /** Копейки за час. */
  laborRatePerHour: number;
  /** Копейки упаковки по умолчанию, если у рецепта своя не задана. */
  packagingCostDefault: number;
}

/** Читает настройки себестоимости одним обращением к реестру настроек. */
export async function readCostOptions(settings: SettingsRepository): Promise<CostOptions> {
  const values = await settings.getAll();

  return {
    laborRatePerHour: values.labor_rate_per_hour,
    packagingCostDefault: values.packaging_cost_default,
  };
}

/** Строка рецепта в объёме расчёта: количество, единица, отход и цена. */
export interface CostItemInput {
  /** Количество в единице `unit`. */
  qty: number;
  /** Единица количества строки. */
  unit: Unit;
  /** Отход, проценты `0..100`. */
  wastePct: number;
  /** Цена за базовую единицу: снимок строки или текущая цена ингредиента. */
  baseUnitPrice: number;
}

/** Рецепт в объёме расчёта: выход, труд и упаковка. */
export interface CostRecipeInput {
  /** Копейки упаковки батча; `null` — взять настройку по умолчанию. */
  packagingCost: number | null;
  /** Минуты труда на батч. */
  laborMinutes: number;
  /** Сколько единиц изделия даёт рецепт. */
  yieldQty: number;
}

/** Считает себестоимость батча и единицы изделия доменной функцией. */
export function computeRecipeCost(
  recipe: CostRecipeInput,
  items: readonly CostItemInput[],
  options: CostOptions,
): RecipeCost {
  return recipeCost(
    {
      packagingCost: recipe.packagingCost,
      laborMinutes: recipe.laborMinutes,
      yieldQty: recipe.yieldQty,
    },
    items.map((item) => ({
      qtyInBaseUnits: toBaseUnits(item.qty, item.unit),
      baseUnitPrice: item.baseUnitPrice,
      wastePct: item.wastePct,
    })),
    options,
  );
}

/** Стоимость одной строки рецепта (для `RecipeItemView.lineCost`). */
export function computeLineCost(item: CostItemInput): number {
  return ingredientLineCost({
    qtyInBaseUnits: toBaseUnits(item.qty, item.unit),
    baseUnitPrice: item.baseUnitPrice,
    wastePct: item.wastePct,
  });
}

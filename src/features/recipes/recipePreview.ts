/**
 * Предпросмотр себестоимости и рекомендуемой цены в редакторе рецепта
 * (этап 4, §3.1, §7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Модуль чистый: без React и без базы. Считает тем же доменным
 * [`recipeCost`](../../domain/cost.ts:120), которым пользуется репозиторий, —
 * значения совпадают копейка в копейку, а не живут «второй формулой».
 * Отличается лишь источник данных: репозиторий читает снимки строк, редактор —
 * ещё не сохранённый черновик.
 *
 * Формула (§3.1):
 *
 * ```
 * line_ingredient = round(qty_base × base_unit_price × (1 + waste_pct/100))
 * batch           = Σ строк + упаковка (рецепта или настройки) + труд
 * unit_cost       = round(batch / yield_qty)
 * ```
 *
 * Рекомендуемая цена — подсказка по целевой марже (§3.2); в базовую цену
 * изделия сама собой не записывается.
 */

import { ingredientLineCost, recipeCost, recommendedPriceForMargin } from '@/domain/cost';
import type { RecipeCost, RecipeCostOptions, RecipeCostItem } from '@/domain/cost';
import { parseAmountToKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import { areUnitsCompatible, toBaseUnits } from '@/domain/units';

import { parseQuantityInput } from './ingredientLabels';
import type { RecipeDraft, RecipeItemDraft } from './recipeDraft';

/** Стоимость строки черновика; `null` — строка неполна или единица несовместима. */
export function draftItemLineCost(item: RecipeItemDraft): Kopecks | null {
  if (item.ingredientId === '' || item.baseUnitPrice === null) return null;
  if (!areUnitsCompatible(item.unit, item.ingredientUnit)) return null;

  const qty = parseQuantityInput(item.qty);
  if (qty === null || qty <= 0) return null;

  const wasteRaw = item.wastePct.trim();
  const wastePct = wasteRaw === '' ? 0 : parseQuantityInput(wasteRaw);
  if (wastePct === null || wastePct < 0 || wastePct > 100) return null;

  return ingredientLineCost({
    qtyInBaseUnits: toBaseUnits(qty, item.unit),
    baseUnitPrice: item.baseUnitPrice,
    wastePct,
  });
}

/** Строки черновика, пригодные для расчёта себестоимости замеса. */
export function draftCostItems(items: readonly RecipeItemDraft[]): RecipeCostItem[] {
  const result: RecipeCostItem[] = [];
  for (const item of items) {
    if (item.ingredientId === '' || item.baseUnitPrice === null) continue;
    if (!areUnitsCompatible(item.unit, item.ingredientUnit)) continue;

    const qty = parseQuantityInput(item.qty);
    if (qty === null || qty <= 0) continue;

    const wasteRaw = item.wastePct.trim();
    const wastePct = wasteRaw === '' ? 0 : parseQuantityInput(wasteRaw);
    if (wastePct === null || wastePct < 0 || wastePct > 100) continue;

    result.push({
      qtyInBaseUnits: toBaseUnits(qty, item.unit),
      baseUnitPrice: item.baseUnitPrice,
      wastePct,
    });
  }
  return result;
}

/** Итог предпросмотра: разложение себестоимости и рекомендуемая цена. */
export interface RecipePreview {
  cost: RecipeCost;
  /** Рекомендуемая цена по целевой марже; `null` — цель некорректна. */
  recommendedPrice: Kopecks | null;
  /** Есть ли хотя бы одна годная строка — иначе предпросмотр «пустой». */
  hasItems: boolean;
}

/** Значения выхода, труда и упаковки, разобранные из черновика. */
function parseHeader(draft: RecipeDraft): {
  yieldQty: number;
  laborMinutes: number;
  packagingCost: Kopecks | null;
} {
  const yieldQty = parseQuantityInput(draft.yieldQty) ?? 0;
  const laborMinutesRaw = draft.laborMinutes.trim();
  const laborMinutes = laborMinutesRaw === '' ? 0 : (parseQuantityInput(laborMinutesRaw) ?? 0);

  const packagingRaw = draft.packagingCost.trim();
  const packagingCost = packagingRaw === '' ? null : parseAmountToKopecks(packagingRaw);

  return {
    yieldQty: yieldQty > 0 ? yieldQty : 1,
    laborMinutes: Number.isInteger(laborMinutes) && laborMinutes >= 0 ? laborMinutes : 0,
    packagingCost,
  };
}

/**
 * Считает себестоимость и рекомендуемую цену по черновику.
 * `options` — ставка труда и упаковка по умолчанию из настроек (§6).
 */
export function previewRecipeCost(
  draft: RecipeDraft,
  options: RecipeCostOptions,
  targetMarginPercent: number,
): RecipePreview {
  const header = parseHeader(draft);
  const items = draftCostItems(draft.items);

  const cost = recipeCost(
    {
      packagingCost: header.packagingCost,
      laborMinutes: header.laborMinutes,
      yieldQty: header.yieldQty,
    },
    items,
    options,
  );

  return {
    cost,
    recommendedPrice: recommendedPriceForMargin(cost.unitCost, targetMarginPercent),
    hasItems: items.length > 0,
  };
}

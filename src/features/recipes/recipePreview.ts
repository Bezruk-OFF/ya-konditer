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
 * Формула (§3.1; упаковка вынесена в затраты заказа — фаза 5.0; формула
 * строки пересмотрена правкой №1 EDIT-6 `plans/EDIT-6-COST-PRECISION.md`:
 * считается из пары «цена/размер упаковки»):
 *
 * ```
 * line_ingredient = round(pack_price × qty_base × (1 + waste_pct/100) / pack_size)
 * batch           = Σ строк + труд
 * unit_cost       = round(batch / yield_qty)
 * ```
 *
 * Рекомендуемая цена — подсказка по целевой марже (§3.2); в базовую цену
 * изделия сама собой не записывается.
 */

import { ingredientLineCost, recipeCost, recommendedPriceForMargin } from '@/domain/cost';
import type { RecipeCost, RecipeCostOptions, RecipeCostItem } from '@/domain/cost';
import type { Kopecks } from '@/domain/money';
import { areUnitsCompatible, toBaseUnits } from '@/domain/units';

import { parseQuantityInput } from './ingredientLabels';
import type { RecipeDraft, RecipeItemDraft } from './recipeDraft';

/** Стоимость строки черновика; `null` — строка неполна или единица несовместима. */
export function draftItemLineCost(item: RecipeItemDraft): Kopecks | null {
  if (item.ingredientId === '' || item.packPrice === null || item.packSize === null) return null;
  if (!areUnitsCompatible(item.unit, item.ingredientUnit)) return null;

  const qty = parseQuantityInput(item.qty);
  if (qty === null || qty <= 0) return null;

  const wasteRaw = item.wastePct.trim();
  const wastePct = wasteRaw === '' ? 0 : parseQuantityInput(wasteRaw);
  if (wastePct === null || wastePct < 0 || wastePct > 100) return null;

  return ingredientLineCost({
    qtyInBaseUnits: toBaseUnits(qty, item.unit),
    packPrice: item.packPrice,
    packSize: item.packSize,
    wastePct,
  });
}

/** Строки черновика, пригодные для расчёта себестоимости замеса. */
export function draftCostItems(items: readonly RecipeItemDraft[]): RecipeCostItem[] {
  const result: RecipeCostItem[] = [];
  for (const item of items) {
    if (item.ingredientId === '' || item.packPrice === null || item.packSize === null) continue;
    if (!areUnitsCompatible(item.unit, item.ingredientUnit)) continue;

    const qty = parseQuantityInput(item.qty);
    if (qty === null || qty <= 0) continue;

    const wasteRaw = item.wastePct.trim();
    const wastePct = wasteRaw === '' ? 0 : parseQuantityInput(wasteRaw);
    if (wastePct === null || wastePct < 0 || wastePct > 100) continue;

    result.push({
      qtyInBaseUnits: toBaseUnits(qty, item.unit),
      packPrice: item.packPrice,
      packSize: item.packSize,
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

/** Значения выхода и труда, разобранные из черновика. */
function parseHeader(draft: RecipeDraft): {
  yieldQty: number;
  laborMinutes: number;
} {
  const yieldQty = parseQuantityInput(draft.yieldQty) ?? 0;
  const laborMinutesRaw = draft.laborMinutes.trim();
  const laborMinutes = laborMinutesRaw === '' ? 0 : (parseQuantityInput(laborMinutesRaw) ?? 0);

  return {
    yieldQty: yieldQty > 0 ? yieldQty : 1,
    laborMinutes: Number.isInteger(laborMinutes) && laborMinutes >= 0 ? laborMinutes : 0,
  };
}

/**
 * Считает себестоимость и рекомендуемую цену по черновику.
 * `options` — ставка труда из настроек (§6).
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

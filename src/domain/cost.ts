/**
 * Себестоимость изделия по рецепту и рекомендуемая цена (§3.1, §3.2
 * `plans/STAGE-4-RECIPES.md`).
 *
 * Модуль чистый: без React, без БД, покрывается юнит-тестами без устройства.
 * Здесь живёт **единственная** доменная формула себестоимости: и редактор
 * рецепта, и авто-себестоимость позиции заказа, и снимок заказа считают по ней.
 * Две разные себестоимости одного изделия — самый дорогой класс ошибок
 * в приложении (риск §9), поэтому округление выполняется один раз на строку
 * ингредиента — тем же приёмом, что `lineTotalKopecks()`/`itemsCostKopecks()`.
 *
 * Формула (§3.1):
 *
 * ```
 * line_ingredient   = round(qty_base × base_unit_price × (1 + waste_pct/100))
 * batch_ingredients = Σ line_ingredient
 * batch_packaging   = recipes.packaging_cost ?? settings.packaging_cost_default
 * batch_labor       = labor_rate_per_hour × labor_minutes / 60
 * batch_cost        = batch_ingredients + batch_packaging + batch_labor
 * unit_cost         = round(batch_cost / yield_qty)
 * ```
 *
 * Доставка, дополнительные расходы и налог в себестоимость изделия НЕ входят
 * (§7 плана); маржа считается только по изделиям.
 */

import { roundKopecks, sumKopecks, unitPriceKopecks } from './money';
import type { Kopecks } from './money';

/**
 * Строка рецепта в объёме, нужном себестоимости.
 *
 * `qtyInBaseUnits` — количество, уже приведённое к базовой единице измерения
 * ингредиента (`g`/`ml`/`pcs`) доменным [`toBaseUnits()`](units.ts). Цена —
 * копейки за базовую единицу. Отход — проценты `0..100` (границы проверяет
 * репозиторий, домен терпит любое конечное значение и отсекает мусор).
 */
export interface RecipeCostItem {
  /** Количество в базовой единице измерения ингредиента. */
  qtyInBaseUnits: number;
  /** Копейки за базовую единицу. */
  baseUnitPrice: Kopecks;
  /** Отход, проценты (`0..100`). */
  wastePct: number;
}

/** Рецепт в объёме, нужном себестоимости батча. */
export interface RecipeCostRecipe {
  /** Копейки упаковки на батч; `null` — взять настройку по умолчанию. */
  packagingCost: Kopecks | null;
  /** Минуты труда на батч; `≥ 0`. */
  laborMinutes: number;
  /** Сколько единиц изделия даёт рецепт; `> 0`. */
  yieldQty: number;
}

/** Настройки, участвующие в себестоимости (ставка труда и упаковка по умолчанию). */
export interface RecipeCostOptions {
  /** Копейки в час. */
  laborRatePerHour: Kopecks;
  /** Копейки упаковки, если у рецепта своя не задана. */
  packagingCostDefault: Kopecks;
}

/**
 * Разложение себестоимости батча и одной единицы изделия.
 * Все суммы — целые копейки; `unitCost` — себестоимость ОДНОЙ единицы изделия.
 */
export interface RecipeCost {
  /** Сумма округлённых строк ингредиентов. */
  ingredientsCost: Kopecks;
  /** Упаковка батча (из рецепта или из настройки). */
  packagingCost: Kopecks;
  /** Труд на батч. */
  laborCost: Kopecks;
  /** Себестоимость всего батча. */
  batchCost: Kopecks;
  /** Себестоимость одной единицы изделия: `round(batchCost / yieldQty)`. */
  unitCost: Kopecks;
}

/**
 * Стоимость строки ингредиента: `round(qty_base × base_unit_price × (1 + waste_pct/100))`.
 *
 * Отход применяется к строке и округляется **один раз** — правило денег.
 * Некорректный вход (не конечное, отрицательное количество/цена, отход `< 0`)
 * сворачивается к нулю строки: расчёт не должен «взрываться» из-за мусора,
 * этим занимается валидация на границе репозитория.
 */
export function ingredientLineCost(item: RecipeCostItem): Kopecks {
  const { qtyInBaseUnits, baseUnitPrice, wastePct } = item;

  if (!Number.isFinite(qtyInBaseUnits) || qtyInBaseUnits < 0) return 0;
  if (!Number.isFinite(baseUnitPrice) || baseUnitPrice < 0) return 0;

  const safeWaste = Number.isFinite(wastePct) && wastePct > 0 ? wastePct : 0;
  const withWaste = qtyInBaseUnits * baseUnitPrice * (1 + safeWaste / 100);

  return roundKopecks(withWaste);
}

/**
 * Сумма округлённых строк ингредиентов батча.
 * Сумма именно округлённых строк, а не округление суммы: так рецепт, снимок
 * заказа и авто-расчёт сходятся копейка в копейку (§3.1).
 */
export function batchIngredientsCost(items: readonly RecipeCostItem[]): Kopecks {
  return sumKopecks(items.map(ingredientLineCost));
}

/**
 * Полная себестоимость рецепта: ингредиенты с отходом + упаковка + труд,
 * приведённые к одной единице изделия.
 *
 * Упаковка берётся из рецепта, если задана, иначе — из настройки по умолчанию.
 * Труд — почасовой ставке и минутам батча. И ингредиенты, и упаковка, и труд
 * **делятся на `yieldQty`**: кондитер считает стоимость батча и приводит её
 * к одной единице (§3.1).
 */
export function recipeCost(
  recipe: RecipeCostRecipe,
  items: readonly RecipeCostItem[],
  options: RecipeCostOptions,
): RecipeCost {
  const ingredientsCost = batchIngredientsCost(items);
  const packagingCost = recipe.packagingCost ?? options.packagingCostDefault;

  const laborMinutes = Number.isFinite(recipe.laborMinutes) ? recipe.laborMinutes : 0;
  const laborRate = Number.isFinite(options.laborRatePerHour) ? options.laborRatePerHour : 0;
  const laborCost = roundKopecks((laborRate * laborMinutes) / 60);

  const batchCost = ingredientsCost + packagingCost + laborCost;

  return {
    ingredientsCost,
    packagingCost,
    laborCost,
    batchCost,
    unitCost: unitProductCost(batchCost, recipe.yieldQty),
  };
}

/**
 * Себестоимость одной единицы изделия: `round(batchCost / yieldQty)`.
 *
 * При нулевом или отрицательном выходе возвращает `0` — деление на ноль
 * недопустимо, а валидация `yieldQty > 0` стоит на границе репозитория.
 */
export function unitProductCost(batchCost: Kopecks, yieldQty: number): Kopecks {
  return unitPriceKopecks(batchCost, yieldQty);
}

/**
 * Рекомендуемая цена единицы изделия по целевой марже (§3.2).
 *
 * Маржинальность = `маржа / доход`, поэтому цена от себестоимости единицы:
 *
 * ```
 * revenue = unit_cost / (1 − target_margin_percent/100)
 * price   = ceil(revenue)
 * ```
 *
 * Округление **вверх**, чтобы цель по марже не была недобрана копейкой.
 * При `m = 0` цена равна себестоимости. `m ≥ 100` (или отрицательный `m`),
 * а также некорректный вход дают `null` — деление на ноль или отрицательная
 * цена недопустимы, а не «примерное» число.
 */
export function recommendedPriceForMargin(
  unitCost: Kopecks,
  targetMarginPercent: number,
): Kopecks | null {
  if (!Number.isFinite(unitCost) || unitCost < 0) return null;
  if (!Number.isFinite(targetMarginPercent)) return null;
  if (targetMarginPercent < 0 || targetMarginPercent >= 100) return null;

  const revenue = unitCost / (1 - targetMarginPercent / 100);
  if (!Number.isFinite(revenue)) return null;

  return Math.ceil(revenue);
}

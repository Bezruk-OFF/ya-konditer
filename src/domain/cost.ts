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
 * Формула (§3.1; упаковка вынесена в затраты конкретного заказа — фаза 5.0
 * `plans/STAGE-5-FINANCE.md`, решения №21, №27, №28; формула строки
 * пересмотрена правкой №1 EDIT-6 `plans/EDIT-6-COST-PRECISION.md`, §2 §3.1 —
 * считается из пары «цена/размер упаковки», без промежуточной цены за единицу):
 *
 * ```
 * line_ingredient   = round(pack_price × qty_base × (1 + waste_pct/100) / pack_size)
 * batch_ingredients = Σ line_ingredient
 * batch_labor       = labor_rate_per_hour × labor_minutes / 60
 * batch_cost        = batch_ingredients + batch_labor
 * unit_cost         = round(batch_cost / yield_qty)
 * ```
 *
 * Доставка, дополнительные расходы, налог и упаковка в себестоимость изделия
 * НЕ входят (§7 плана, фаза 5.0); упаковка — индивидуальная затрата заказа.
 * Маржа считается только по изделиям.
 */

import { roundKopecks, sumKopecks, unitPriceKopecks } from './money';
import type { Kopecks } from './money';
import { convertQuantity } from './units';
import type { Unit } from './units';

/**
 * Строка рецепта в объёме, нужном себестоимости.
 *
 * `qtyInBaseUnits` — количество, уже приведённое к базовой единице измерения
 * ингредиента (`g`/`ml`/`pcs`) доменным [`toBaseUnits()`](units.ts). Цена —
 * пара «копейки за упаковку» и «размер упаковки в базовой единице»: деление
 * на размер выполняется один раз вместе с умножением на количество, поэтому
 * потеря точности «цены за единицу» не материализуется. Отход — проценты
 * `0..100` (границы проверяет репозиторий, домен терпит любое конечное
 * значение и отсекает мусор).
 */
export interface RecipeCostItem {
  /** Количество в базовой единице измерения ингредиента. */
  qtyInBaseUnits: number;
  /** Копейки за упаковку. */
  packPrice: Kopecks;
  /** Размер упаковки в базовой единице ингредиента; `> 0`. */
  packSize: number;
  /** Отход, проценты (`0..100`). */
  wastePct: number;
}

/** Рецепт в объёме, нужном себестоимости батча. */
export interface RecipeCostRecipe {
  /** Минуты труда на батч; `≥ 0`. */
  laborMinutes: number;
  /** Сколько единиц изделия даёт рецепт; `> 0`. */
  yieldQty: number;
}

/** Настройки, участвующие в себестоимости (ставка труда). */
export interface RecipeCostOptions {
  /** Копейки в час. */
  laborRatePerHour: Kopecks;
}

/**
 * Разложение себестоимости батча и одной единицы изделия.
 * Все суммы — целые копейки; `unitCost` — себестоимость ОДНОЙ единицы изделия.
 */
export interface RecipeCost {
  /** Сумма округлённых строк ингредиентов. */
  ingredientsCost: Kopecks;
  /** Труд на батч. */
  laborCost: Kopecks;
  /** Себестоимость всего батча. */
  batchCost: Kopecks;
  /** Себестоимость одной единицы изделия: `round(batchCost / yieldQty)`. */
  unitCost: Kopecks;
}

/**
 * Стоимость строки ингредиента:
 * `round(pack_price × qty_base × (1 + waste_pct/100) / pack_size)`.
 *
 * **Единственная точка округления себестоимости строки** (правка №1 EDIT-6):
 * деление на размер упаковки и умножение на количество выполняются до одного
 * `roundKopecks()`, промежуточной цены «за единицу» в расчёте нет. Отход
 * применяется к строке и округляется **один раз** — правило денег.
 * Некорректный вход (не конечное, отрицательное количество/цена, `packSize <= 0`)
 * сворачивается к нулю строки: расчёт не должен «взрываться» из-за мусора,
 * этим занимается валидация на границе репозитория.
 */
export function ingredientLineCost(item: RecipeCostItem): Kopecks {
  const { qtyInBaseUnits, packPrice, packSize, wastePct } = item;

  if (!Number.isFinite(qtyInBaseUnits) || qtyInBaseUnits < 0) return 0;
  if (!Number.isFinite(packPrice) || packPrice < 0) return 0;
  if (!Number.isFinite(packSize) || packSize <= 0) return 0;

  const safeWaste = Number.isFinite(wastePct) && wastePct > 0 ? wastePct : 0;
  const withWaste = qtyInBaseUnits * (1 + safeWaste / 100);

  return roundKopecks((packPrice * withWaste) / packSize);
}

/**
 * Стоимость строки из пары «цена/размер упаковки» без сборки объекта.
 *
 * Тонкая обёртка над [`ingredientLineCost()`](cost.ts:85), чтобы репозитории
 * не собирали `RecipeCostItem` вручную: одна и та же формула и одно
 * округление на строку (правка №1 EDIT-6, §3.1).
 */
export function packLineKopecks(
  packPrice: Kopecks,
  packSize: number,
  qtyInBaseUnits: number,
  wastePct: number,
): Kopecks {
  return ingredientLineCost({ qtyInBaseUnits, packPrice, packSize, wastePct });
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
 * Полная себестоимость рецепта: ингредиенты с отходом + труд, приведённые
 * к одной единице изделия. Упаковка в себестоимость изделия НЕ входит —
 * это индивидуальная затрата конкретного заказа (фаза 5.0).
 *
 * Труд — по почасовой ставке и минутам батча. И ингредиенты, и труд
 * **делятся на `yieldQty`**: кондитер считает стоимость батча и приводит её
 * к одной единице (§3.1).
 */
export function recipeCost(
  recipe: RecipeCostRecipe,
  items: readonly RecipeCostItem[],
  options: RecipeCostOptions,
): RecipeCost {
  const ingredientsCost = batchIngredientsCost(items);

  const laborMinutes = Number.isFinite(recipe.laborMinutes) ? recipe.laborMinutes : 0;
  const laborRate = Number.isFinite(options.laborRatePerHour) ? options.laborRatePerHour : 0;
  const laborCost = roundKopecks((laborRate * laborMinutes) / 60);

  const batchCost = ingredientsCost + laborCost;

  return {
    ingredientsCost,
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
 * Себестоимость одной единицы изделия в целевой единице:
 * `round(batchCost / convertQuantity(yieldQty, yieldUnit, targetUnit))`.
 *
 * **Единственная точка** пересчёта себестоимости на произвольную единицу
 * (принцип «одна формула на понятие», правка №4 EDIT-26). Выход рецепта
 * приводится к единице позиции доменной [`convertQuantity()`](units.ts:115):
 * `unitCost(kg) = unitCost(g) × 1000`. Несовместимые величины (`kg` к `pcs`)
 * дают `null`, а не «похожее» число — молчаливое допущение это источник двух
 * разных себестоимостей одного изделия. Некорректный вход (не конечное,
 * отрицательное, нулевой выход) также даёт `null`.
 */
export function unitCostForUnit(
  batchCost: Kopecks,
  yieldQty: number,
  yieldUnit: Unit,
  targetUnit: Unit,
): Kopecks | null {
  const yieldInTarget = convertQuantity(yieldQty, yieldUnit, targetUnit);
  if (yieldInTarget === null || yieldInTarget <= 0) return null;
  if (!Number.isFinite(batchCost) || batchCost < 0) return null;
  return roundKopecks(batchCost / yieldInTarget);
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

/**
 * Единицы измерения ингредиентов и рецептов: величины, совместимость
 * и пересчёт количества (§3 `plans/STAGE-4-RECIPES.md`).
 *
 * Почему отдельный модуль. Единицы — first-class сущность (§11 плана): от них
 * зависит, сойдётся ли себестоимость одного рецепта, посчитанная в разных местах.
 * Пересчёт количества живёт ровно здесь, в одном чистом модуле без React и БД,
 * и покрывается юнит-тестами без устройства.
 *
 * Правила (§3, решение закрыто):
 *
 * - у каждой единицы ровно одна величина: масса (`g`, `kg`), объём (`ml`, `l`),
 *   штуки (`pcs`);
 * - пересчёт возможен только внутри одной величины; `kg ↔ ml`, `pcs ↔ g`
 *   несовместимы и дают `null`, а не «похожее» число;
 * - базовая единица однозначна: `g` для массы, `ml` для объёма, `pcs` для штук.
 *   Именно в базовых единицах хранится цена за единицу ингредиента
 *   (`ingredients.base_unit_price`).
 *
 * Ошибка наружу не бросается: несовместимость и некорректный вход возвращают
 * `null`, а решение «это ошибка валидации» принимает репозиторий.
 */

import { roundKopecks } from './money';
import type { Kopecks } from './money';

/**
 * Допустимые единицы измерения. Единственный источник правды для схемы,
 * валидации и интерфейса — `schema.ts` реэкспортирует этот массив.
 */
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml'] as const;

/** Единица измерения количества. */
export type Unit = (typeof UNITS)[number];

/** Физическая величина, к которой относится единица. */
export type UnitDimension =
  /** Масса: `g`, `kg`. */
  | 'mass'
  /** Объём: `ml`, `l`. */
  | 'volume'
  /** Штуки: `pcs`. Изолированы от массы и объёма. */
  | 'pieces';

/** Базовая единица каждой величины. Одна величина — одна базовая единица. */
export const BASE_UNITS: { readonly [D in UnitDimension]: Unit } = {
  mass: 'g',
  volume: 'ml',
  pieces: 'pcs',
};

/**
 * Единица отображения каждой величины: масса показывается в кг, объём — в л,
 * штуки — в шт. Это НЕ базовая единица хранения (`g`/`ml`/`pcs`): хранение и
 * цена остаются в базовых единицах (см. заголовок модуля), меняется только показ.
 */
const DISPLAY_UNITS: { readonly [D in UnitDimension]: Unit } = {
  mass: 'kg',
  volume: 'l',
  pieces: 'pcs',
};

/** Величина, к которой относится единица. */
const DIMENSION_BY_UNIT: { readonly [U in Unit]: UnitDimension } = {
  g: 'mass',
  kg: 'mass',
  ml: 'volume',
  l: 'volume',
  pcs: 'pieces',
};

/**
 * Коэффициент пересчёта единицы в базовую единицу своего измерения.
 * `kg` — 1000 граммов, `l` — 1000 миллилитров, базовые единицы — 1.
 */
const FACTOR_TO_BASE: { readonly [U in Unit]: number } = {
  g: 1,
  kg: 1000,
  ml: 1,
  l: 1000,
  pcs: 1,
};

/** Проверяет, что значение — известная единица измерения. */
export function isUnit(value: unknown): value is Unit {
  return typeof value === 'string' && (UNITS as readonly string[]).includes(value);
}

/**
 * Относит единицу к величине: масса, объём или штуки.
 * Вход ограничен известными единицами — иначе это ошибка типов на границе.
 */
export function unitDimension(unit: Unit): UnitDimension {
  return DIMENSION_BY_UNIT[unit];
}

/** Базовая единица для величины указанной единицы (`g`/`ml`/`pcs`). */
export function baseUnitOf(unit: Unit): Unit {
  return BASE_UNITS[unitDimension(unit)];
}

/** Совместимы ли единицы: относятся к одной величине. */
export function areUnitsCompatible(from: Unit, to: Unit): boolean {
  return unitDimension(from) === unitDimension(to);
}

/**
 * Единица отображения для величины: массу показываем в `kg`, объём — в `l`,
 * штуки — в `pcs`. Это НЕ базовая единица хранения (`g`/`ml`/`pcs`) — хранение и
 * цена остаются в базовых единицах (см. заголовок модуля), меняется только показ.
 *
 * Пересчёт в неё выполняется существующим
 * [`convertQuantity(value, unit, displayUnit(unit))`](units.ts:115): второй
 * таблицы коэффициентов не создаётся (прецедент EDIT-26). Так «`г`/`кг` всегда к
 * `кг`, `мл`/`л` всегда к `л`» выполняется буквально: `200 г` → `0,2 кг`,
 * `500 мл` → `0,5 л`.
 */
export function displayUnit(unit: Unit): Unit {
  return DISPLAY_UNITS[unitDimension(unit)];
}

/**
 * Приводит количество к базовой единице измерения (`g`, `ml`, `pcs`).
 *
 * Некорректное (не конечное или отрицательное) количество даёт `0`: расчёт
 * себестоимости не должен «взрываться» из-за мусорного входа — этим занимается
 * валидация на границе репозитория.
 */
export function toBaseUnits(value: number, unit: Unit): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value * FACTOR_TO_BASE[unit];
}

/**
 * Пересчитывает количество между совместимыми единицами одной величины.
 *
 * Несовместимые величины (например `kg` и `ml`, `pcs` и `g`) дают `null`,
 * а не «похожее» число: молчаливое допущение — источник двух разных
 * себестоимостей одного рецепта. Некорректное количество также даёт `null`.
 */
export function convertQuantity(value: number, from: Unit, to: Unit): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  if (!areUnitsCompatible(from, to)) return null;

  // Приводим к базовой единице измерения, затем — к целевой.
  const inBase = value * FACTOR_TO_BASE[from];
  return inBase / FACTOR_TO_BASE[to];
}

/**
 * Цена за базовую единицу измерения: `round(packPrice / packSize)`.
 *
 * **Справочная величина (display-only).** С правкой №1 EDIT-6
 * (`plans/EDIT-6-COST-PRECISION.md`, §2 решение №5) она больше НЕ участвует
 * в себестоимости: себестоимость строки считается из пары «цена/размер
 * упаковки» доменной [`ingredientLineCost()`](cost.ts:85) с единственным
 * округлением. Эта функция остаётся для показа и сортировки справочника
 * ингредиентов. Округление выполняется один раз через
 * [`roundKopecks()`](money.ts:33).
 *
 * `packSize` должен быть положительным конечным числом, `packPrice` — целыми
 * неотрицательными копейками; некорректный вход даёт `0`.
 */
export function baseUnitPriceKopecks(packPrice: Kopecks, packSize: number): Kopecks {
  if (!Number.isFinite(packSize) || packSize <= 0) return 0;
  if (!Number.isFinite(packPrice) || packPrice < 0) return 0;
  return roundKopecks(packPrice / packSize);
}

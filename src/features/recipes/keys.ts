/**
 * Ключи кэша ингредиентов и рецептов (этап 4, §7.1 `plans/STAGE-4-RECIPES.md`).
 *
 * Повторяет приём каталога и заказов: ключ — детерминированная строка, а не
 * массив, поэтому его удобно сравнивать в тестах и хранить в `Record`.
 * Префиксы позволяют адресовать инвалидацию по подмножеству после мутации.
 *
 * Разделение ключей по смыслу:
 *
 * - `ingredients|list|<статус>|<поиск>|<порядок>` — выборки справочника;
 *   фильтры входят в ключ, потому что репозиторий фильтрует и сортирует сам;
 * - `ingredients|option|<поиск>|<limit>` — варианты поиска для редактора
 *   рецепта и мастера заказа;
 * - `ingredients|item|<id>` — карточка ингредиента для формы и смены цены;
 * - `recipes|product|<productId>` — рецепт изделия (активный рецепт у изделия
 *   один);
 * - `recipes|cost|<productId>` — авто-себестоимость изделия для мастера заказа.
 *
 * Инвалидация никогда не адресует ключи заказов (`orders|…`, `today|…`,
 * `calendar|…`): снимки заказов не зависят от рецепта и цены ингредиента
 * (§7.1). Заказы живут в отдельном сторе, и префиксы этого модуля их не
 * пересекают.
 */

import type { IngredientFilters } from '@/data/repositories/ingredients';

/** Префикс всех ключей ингредиентов: по нему инвалидация находит подмножество. */
export const INGREDIENTS_PREFIX = 'ingredients|';

/** Префикс ключей выборок списка ингредиентов. */
export const INGREDIENTS_LIST_PREFIX = 'ingredients|list|';

/** Префикс ключей вариантов поиска ингредиентов. */
export const INGREDIENTS_OPTION_PREFIX = 'ingredients|option|';

/** Префикс ключей карточек ингредиентов. */
export const INGREDIENTS_ITEM_PREFIX = 'ingredients|item|';

/** Префикс всех ключей рецептов: покрывает и рецепт изделия, и себестоимость. */
export const RECIPES_PREFIX = 'recipes|';

/** Префикс ключей рецептов изделий. */
export const RECIPES_PRODUCT_PREFIX = 'recipes|product|';

/** Префикс ключей авто-себестоимости изделий. */
export const RECIPES_COST_PREFIX = 'recipes|cost|';

/** Размер выдачи быстрого поиска ингредиентов по умолчанию. */
export const DEFAULT_INGREDIENT_OPTION_LIMIT = 20;

/**
 * Ключ выборки списка ингредиентов.
 *
 * В ключ входит всё, что меняет состав и порядок строк: статус (действующие,
 * архив, все), поисковая строка и порядок сортировки. Поиск приводится к
 * каноническому виду — нижний регистр и обрезка пробелов по краям, — чтобы
 * «Сахар» и «сахар » не плодили ключи.
 */
export function ingredientsListKey(filters: IngredientFilters = {}): string {
  return [
    'ingredients|list',
    filters.status ?? 'active',
    (filters.query ?? '').trim().toLowerCase(),
    filters.sort ?? 'name_asc',
  ].join('|');
}

/** Ключ вариантов поиска ингредиентов для быстрого выбора. */
export function ingredientsOptionKey(query: string, limit: number): string {
  return `${INGREDIENTS_OPTION_PREFIX}${(query ?? '').trim().toLowerCase()}|${limit}`;
}

/** Ключ карточки ингредиента по идентификатору. */
export function ingredientKey(id: string): string {
  return `${INGREDIENTS_ITEM_PREFIX}${id}`;
}

/** Ключ рецепта изделия по идентификатору изделия. */
export function recipeProductKey(productId: string): string {
  return `${RECIPES_PRODUCT_PREFIX}${productId}`;
}

/** Ключ авто-себестоимости изделия по идентификатору изделия. */
export function recipeCostKey(productId: string): string {
  return `${RECIPES_COST_PREFIX}${productId}`;
}

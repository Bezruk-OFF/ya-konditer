/**
 * Одноразовый результат создания ингредиента из пикера рецепта (правка EDIT-35).
 *
 * Разрыв, который закрывает модуль. Кондитер открывает пикер на строке рецепта,
 * уходит в форму создания ингредиента, сохраняет его — и должен вернуться на
 * **уже смонтированный** экран рецепта с готовым вариантом для подстановки.
 * Экран рецепта лежит ниже в корневом `Stack` и не размонтируется, поэтому
 * передать результат можно только через внешний канал, а не через параметры
 * маршрута (`router.setParams` адресует лишь активный маршрут, а `replace`
 * уничтожил бы несохранённый черновик рецепта).
 *
 * Модуль — **разовый одноразовый результат навигации**, а не реактивное
 * состояние: `setPendingIngredientPick()` кладёт вариант, а
 * `consumePendingIngredientPick()` забирает его и сразу очищает. Это отличает
 * его от мостов EDIT-25/EDIT-28 ([`productBridge`](../catalog/productBridge.ts:1),
 * [`settingsBridge`](../finance/settingsBridge.ts:1)): там наблюдаемое состояние
 * стора, здесь — одно сообщение на один возврат.
 *
 * Модуль React-независим и не хранит ссылок на компоненты, поэтому
 * собирается и проверяется юнит-тестом без устройства.
 *
 * Набор полей варианта — ровно [`IngredientOption`](../../data/repositories/ingredients.ts:48)
 * (`id`, `name`, `unit`, `baseUnitPrice`, `packPrice`, `packSize`), чтобы
 * подстановка шла через существующий [`pickIngredient()`](components/RecipeForm.tsx:147)
 * без второй ветки логики.
 */

import type { IngredientOption, IngredientView } from '@/data/repositories/ingredients';

/**
 * Единственная точка преобразования справочника в вариант выбора пикера.
 *
 * `IngredientView` богаче `IngredientOption`, поэтому здесь явно отбираются
 * нужные поля — «одна формула на понятие»: вариант выбора строится в одном
 * месте и покрывается юнит-тестом.
 */
export function toIngredientOption(ingredient: IngredientView): IngredientOption {
  return {
    id: ingredient.id,
    name: ingredient.name,
    unit: ingredient.unit,
    baseUnitPrice: ingredient.baseUnitPrice,
    packPrice: ingredient.packPrice,
    packSize: ingredient.packSize,
  };
}

/** Ожидающий подстановки вариант; `null` — результата нет. */
let pending: IngredientOption | null = null;

/** Кладёт результат создания ингредиента для подстановки в рецепт. */
export function setPendingIngredientPick(option: IngredientOption): void {
  pending = option;
}

/** Забирает результат и очищает его; `null` — результата нет. */
export function consumePendingIngredientPick(): IngredientOption | null {
  const result = pending;
  pending = null;
  return result;
}

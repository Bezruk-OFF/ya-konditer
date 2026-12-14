/**
 * Точка композиции ингредиентов и рецептов (этап 4, §7 `plans/STAGE-4-RECIPES.md`).
 *
 * Репозитории ингредиентов и рецептов уже собираются общим сервисом заказов:
 * справочник нужен редактору рецепта, а рецепт — авто-себестоимости позиции
 * мастера. Здесь они не пересобираются, а берутся из того же сервиса — так
 * `deps` (`createId`, `now`) и общий экземпляр репозитория настроек остаются
 * управляемыми, а на смену базы слой получает новый набор репозиториев вместе
 * с заказами.
 */

import type { IngredientsRepository } from '@/data/repositories/ingredients';
import type { RecipesRepository } from '@/data/repositories/recipes';

import type { OrdersService } from '@/features/orders/service';

/** Репозитории, которыми пользуется интерфейс рецептов и ингредиентов. */
export interface RecipesService {
  /** Справочник ингредиентов: список, поиск, запись, архив, смена цены. */
  ingredients: IngredientsRepository;
  /** Рецепты изделий: чтение, запись, расчёт себестоимости. */
  recipes: RecipesRepository;
}

/** Собирает сервис рецептов из общего сервиса заказов. */
export function createRecipesService(service: OrdersService): RecipesService {
  return { ingredients: service.ingredients, recipes: service.recipes };
}

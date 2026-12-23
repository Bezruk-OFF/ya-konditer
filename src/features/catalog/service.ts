/**
 * Точка композиции каталога (этап 3, §7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Репозиторий изделий уже собирается общим сервисом заказов: он нужен мастеру
 * заказа для быстрого выбора. Здесь он не пересобирается, а берётся из того же
 * сервиса — так `deps` (`createId`, `now`) остаются управляемыми, а на смену
 * базы каталог получает новый набор репозиториев вместе с заказами.
 *
 * Отдельного модуля данных у каталога нет: схема и миграции не менялись,
 * категория — свободный текст, фото — путь/ссылка в `products.photo_uri`.
 */

import type { CategoryOperationResult, ProductsRepository } from '@/data/repositories/products';

import type { OrdersService } from '@/features/orders/service';

/** Строка управления категориями: имя и число изделий (вариант A, §8.4). */
export interface CategoryRow {
  /** Отображаемое имя: регистр последнего варианта, края/пробелы нормализованы. */
  name: string;
  /** Число изделий категории (включая архивные — как в подсказках формы). */
  count: number;
}

/**
 * Операции над категориями каталога (вариант A).
 *
 * В варианте A категория — производный список значений `products.category`,
 * поэтому «создать впрок» невозможно, а переименование/удаление — операции над
 * изделиями. Слой оставлен отдельным (не на `products`) ради того, чтобы домен
 * экрана управления не зависел от устройства репозитория: смена варианта на B
 * заменит только реализацию этого слоя (§8.4).
 */
export interface CatalogCategoriesService {
  /** Строки управления: категории с числом изделий, в порядке названия. */
  list(): Promise<CategoryRow[]>;
  /** Переименование: массовый `UPDATE` по нормализованному совпадению. */
  rename(from: string, to: string): Promise<CategoryOperationResult>;
  /** Удаление по политике §5 (по умолчанию изделия → «без категории»). */
  remove(
    name: string,
    options?: { onNonEmpty?: 'clear' | 'block' },
  ): Promise<CategoryOperationResult>;
  /** Создание «впрок» — в варианте A идемпотентный no-op (§6). */
  create(name: string): Promise<CategoryOperationResult>;
  /** Число изделий категории. */
  count(name: string, options?: { includeArchived?: boolean }): Promise<number>;
}

/** Репозитории, которыми пользуется интерфейс каталога. */
export interface CatalogService {
  /** Изделия: список с фильтрами, чтение, запись, архив и восстановление. */
  products: ProductsRepository;
  /** Категории: список строк управления и операции (вариант A). */
  categories: CatalogCategoriesService;
}

/**
 * Собирает сервис каталога из общего сервиса заказов.
 *
 * Достаточно сузить вход до `products`: каталогу нужен только репозиторий
 * изделий. Так композиция в приложении передаёт полный `OrdersService`, а тесты
 * могут собрать сервис над одним репозиторием стенда без заглушек.
 */
export function createCatalogService(service: Pick<OrdersService, 'products'>): CatalogService {
  const products = service.products;

  return {
    products,
    categories: {
      async list() {
        // Категории берём вместе с архивными: категория архивного изделия всё
        // ещё существует и возвращается в подсказки при восстановлении. Для
        // каждой считаем изделия — объём v1 мал, а запросы наглядны.
        const names = await products.listCategories({ includeArchived: true });
        const rows: CategoryRow[] = [];
        for (const name of names) {
          rows.push({
            name,
            count: await products.countCategory(name, { includeArchived: true }),
          });
        }
        return rows;
      },
      rename: (from, to) => products.renameCategory(from, to),
      remove: (name, options) => products.deleteCategory(name, options),
      create: (name) => products.createCategory(name),
      count: (name, options) => products.countCategory(name, options),
    },
  };
}

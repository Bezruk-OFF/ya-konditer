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

import type { ProductsRepository } from '@/data/repositories/products';

import type { OrdersService } from '@/features/orders/service';

/** Репозитории, которыми пользуется интерфейс каталога. */
export interface CatalogService {
  /** Изделия: список с фильтрами, чтение, запись, архив и восстановление. */
  products: ProductsRepository;
}

/** Собирает сервис каталога из общего сервиса заказов. */
export function createCatalogService(service: OrdersService): CatalogService {
  return { products: service.products };
}

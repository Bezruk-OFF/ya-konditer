/**
 * Мост инвалидации каталога (правка №3 EDIT-25).
 *
 * Разрыв, который закрывает модуль. Быстрое создание изделия в мастере заказа
 * идёт через **стор заказов** ([`orders.createProduct()`](../orders/store.ts:538)):
 * он пишет в общий репозиторий изделий и обновляет только свои `productOptions`,
 * а кэш каталога об этой мутации не узнаёт. Каталог и заказы делят один
 * репозиторий изделий — мост делает эту общую ссылку наблюдаемой: изменение
 * `productOptions` заказов помечает выборки каталога устаревшими.
 *
 * Направление зависимости сохраняется: `features/catalog → features/orders`
 * (каталог и так зависит от сервиса заказов — [`service.ts`](service.ts:65)).
 * Обратная зависимость `orders → catalog` не вводится.
 *
 * Модуль React-независим: в тестах он собирается над двумя сторами поверх
 * одного стенда `node:sqlite` — как сторы собираются без устройства.
 */

import type { OrdersStoreApi } from '@/features/orders/store';

import type { CatalogStoreApi } from './store';

/**
 * Подписывает инвалидацию каталога на изменение справочника изделий заказов.
 *
 * Запоминает текущую ссылку `productOptions`; при её изменении (Zustand создаёт
 * новый объект на `setState`) вызывает [`catalog.invalidate()`](store.ts:246) —
 * все выборки `catalog|*` помечаются устаревшими и повышается ревизия. Сам
 * запросов мост не порождает: перечитывание произойдёт только у выборок,
 * которые наблюдает смонтированный экран каталога.
 *
 * Возвращает функцию отписки.
 */
export function subscribeCatalogInvalidation(deps: {
  orders: OrdersStoreApi;
  catalog: CatalogStoreApi;
}): () => void {
  let previous = deps.orders.getState().productOptions;

  return deps.orders.subscribe((state) => {
    if (state.productOptions === previous) return;
    previous = state.productOptions;
    deps.catalog.invalidate();
  });
}

/**
 * React-провайдер слоя ингредиентов и рецептов (этап 4).
 *
 * Собирает [`RecipesService`](service.ts) из общего сервиса заказов и держит
 * **один** экземпляр кэша рецептов на дерево. Смена базы даёт новый сервис
 * заказов, а значит и новый кэш — как у каталога и клиентов.
 *
 * Связь с заказами односторонняя: рецепт поставляет авто-себестоимость позиции
 * мастера, но кэш рецептов не зависит от ревизии заказов и **не инвалидирует
 * заказы** — снимки заказов неприкосновенны (§7.1).
 */

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useOrdersService } from '@/features/orders/CompositionProvider';

import { createRecipesService } from './service';
import type { RecipesService } from './service';
import { createRecipesStore } from './store';
import type { RecipesStoreApi } from './store';

const RecipesServiceContext = createContext<RecipesService | null>(null);
const RecipesStoreContext = createContext<RecipesStoreApi | null>(null);

/** Делает сервис рецептов и его кэш доступными хукам под деревом. */
export function RecipesServiceProvider({ children }: { children: ReactNode }) {
  const ordersService = useOrdersService();

  const service = useMemo(() => createRecipesService(ordersService), [ordersService]);
  const store = useMemo(() => createRecipesStore(service), [service]);

  return (
    <RecipesServiceContext.Provider value={service}>
      <RecipesStoreContext.Provider value={store}>{children}</RecipesStoreContext.Provider>
    </RecipesServiceContext.Provider>
  );
}

/** Доступ к сервису рецептов; ошибка заметнее пустых данных. */
export function useRecipesService(): RecipesService {
  const service = useContext(RecipesServiceContext);
  if (service === null) throw new Error('useRecipesService вызван вне RecipesServiceProvider');
  return service;
}

/** Доступ к кэшу рецептов; ошибка заметнее пустых данных. */
export function useRecipesStore(): RecipesStoreApi {
  const store = useContext(RecipesStoreContext);
  if (store === null) throw new Error('useRecipesStore вызван вне RecipesServiceProvider');
  return store;
}

/**
 * React-провайдер слоя каталога (этап 3).
 *
 * Собирает [`CatalogService`](service.ts) из общего сервиса заказов и держит
 * **один** экземпляр кэша каталога на дерево. Смена базы даёт новый сервис
 * заказов, а значит и новый кэш каталога — как у клиентов.
 *
 * Связь с заказами односторонняя и не нужна: заказы хранят снимки названий и
 * цен позиций и на каталог не ссылаются, поэтому каталог не зависит от ревизии
 * заказов. Обратное направление — быстрое создание изделия в мастере заказа —
 * идёт через стор заказов и каталога не касается.
 */

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useOrdersService } from '@/features/orders/CompositionProvider';

import { createCatalogService } from './service';
import type { CatalogService } from './service';
import { createCatalogStore } from './store';
import type { CatalogStoreApi } from './store';

const CatalogServiceContext = createContext<CatalogService | null>(null);
const CatalogStoreContext = createContext<CatalogStoreApi | null>(null);

/** Делает сервис каталога и его кэш доступными хукам под деревом. */
export function CatalogServiceProvider({ children }: { children: ReactNode }) {
  const ordersService = useOrdersService();

  const service = useMemo(() => createCatalogService(ordersService), [ordersService]);
  const store = useMemo(() => createCatalogStore(service), [service]);

  return (
    <CatalogServiceContext.Provider value={service}>
      <CatalogStoreContext.Provider value={store}>{children}</CatalogStoreContext.Provider>
    </CatalogServiceContext.Provider>
  );
}

/** Доступ к сервису каталога; ошибка заметнее пустых данных. */
export function useCatalogService(): CatalogService {
  const service = useContext(CatalogServiceContext);
  if (service === null) throw new Error('useCatalogService вызван вне CatalogServiceProvider');
  return service;
}

/** Доступ к кэшу каталога; ошибка заметнее пустых данных. */
export function useCatalogStore(): CatalogStoreApi {
  const store = useContext(CatalogStoreContext);
  if (store === null) throw new Error('useCatalogStore вызван вне CatalogServiceProvider');
  return store;
}

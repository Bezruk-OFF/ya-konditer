/**
 * React-провайдер слоя каталога (этап 3).
 *
 * Собирает [`CatalogService`](service.ts) из общего сервиса заказов и держит
 * **один** экземпляр кэша каталога на дерево. Смена базы даёт новый сервис
 * заказов, а значит и новый кэш каталога — как у клиентов.
 *
 * Связь с заказами односторонняя: каталог зависит от сервиса заказов (общий
 * репозиторий изделий), заказы на каталог не ссылаются. Быстрое создание
 * изделия в мастере заказа идёт через стор заказов — раньше это было «слепым
 * пятном» каталога. Теперь провайдер закрывает разрыв мостом инвалидации:
 * изменение справочника изделий заказов помечает выборки каталога устаревшими
 * (правка №3 EDIT-25, [`productBridge.ts`](productBridge.ts:1)).
 */

import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';

import { subscribeCatalogInvalidation } from './productBridge';
import { createCatalogService } from './service';
import type { CatalogService } from './service';
import { createCatalogStore } from './store';
import type { CatalogStoreApi } from './store';

const CatalogServiceContext = createContext<CatalogService | null>(null);
const CatalogStoreContext = createContext<CatalogStoreApi | null>(null);

/** Делает сервис каталога и его кэш доступными хукам под деревом. */
export function CatalogServiceProvider({ children }: { children: ReactNode }) {
  const ordersService = useOrdersService();
  const ordersStore = useOrdersStore();

  const service = useMemo(() => createCatalogService(ordersService), [ordersService]);
  const store = useMemo(() => createCatalogStore(service), [service]);

  // Мост инвалидации (правка №3 EDIT-25): изменение справочника изделий в сторе
  // заказов (быстрое создание в мастере) помечает выборки каталога устаревшими.
  // Провайдер живёт внутри `OrdersServiceProvider`, поэтому видит тот же стор
  // заказов и общий репозиторий изделий. Подписка снимается при размонтировании.
  useEffect(
    () => subscribeCatalogInvalidation({ orders: ordersStore, catalog: store }),
    [ordersStore, store],
  );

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

/**
 * React-провайдер слоя финансов (этап 5, §7.1 `plans/STAGE-5-FINANCE.md`).
 *
 * Собирает [`FinanceService`](service.ts) из общего сервиса заказов и держит
 * **один** экземпляр кэша финансов на дерево. Смена базы даёт новый сервис
 * заказов, а значит и новый кэш — как у каталога, клиентов и рецептов.
 *
 * Кэш заказов при этом не пересоздаётся: финансовый слой только читает
 * репозитории из общего сервиса и не заводит второй доступ к БД. Связь
 * односторонняя — **оба** события (смена налоговых настроек и запись заказа/
 * платёж) закрываются **единым** мостом инвалидации
 * ([`subscribeFinanceInvalidation`](settingsBridge.ts:1), правка №3 EDIT-28):
 * подписка на снимок настроек и публикации стора заказов помечает сводку и ряд
 * устаревшими. Снимки заказов неприкосновенны (§1.2), обратной зависимости
 * `orders → finance` нет.
 */

import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';

import { createFinanceService } from './service';
import type { FinanceService } from './service';
import { subscribeFinanceInvalidation } from './settingsBridge';
import { createFinanceStore } from './store';
import type { FinanceStoreApi } from './store';

const FinanceServiceContext = createContext<FinanceService | null>(null);
const FinanceStoreContext = createContext<FinanceStoreApi | null>(null);

/** Делает сервис финансов и его кэш доступными хукам под деревом. */
export function FinanceServiceProvider({ children }: { children: ReactNode }) {
  const ordersService = useOrdersService();
  const ordersStore = useOrdersStore();

  const service = useMemo(() => createFinanceService(ordersService), [ordersService]);
  const store = useMemo(() => createFinanceStore(service), [service]);

  // Мост инвалидации (правка №3 EDIT-28): смена налоговых настроек в снимке
  // стора заказов и публикация записи заказа/платежа (рост `dataRevision`)
  // помечают сводку и ряд устаревшими. Провайдер живёт внутри
  // `OrdersServiceProvider`, поэтому видит тот же стор заказов. Подписка
  // снимается при размонтировании.
  useEffect(
    () => subscribeFinanceInvalidation({ orders: ordersStore, finance: store }),
    [ordersStore, store],
  );

  return (
    <FinanceServiceContext.Provider value={service}>
      <FinanceStoreContext.Provider value={store}>{children}</FinanceStoreContext.Provider>
    </FinanceServiceContext.Provider>
  );
}

/** Доступ к сервису финансов; ошибка заметнее пустых данных. */
export function useFinanceService(): FinanceService {
  const service = useContext(FinanceServiceContext);
  if (service === null) throw new Error('useFinanceService вызван вне FinanceServiceProvider');
  return service;
}

/** Доступ к кэшу финансов; ошибка заметнее пустых данных. */
export function useFinanceStore(): FinanceStoreApi {
  const store = useContext(FinanceStoreContext);
  if (store === null) throw new Error('useFinanceStore вызван вне FinanceServiceProvider');
  return store;
}

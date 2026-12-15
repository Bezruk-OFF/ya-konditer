/**
 * React-провайдер слоя финансов (этап 5, §7.1 `plans/STAGE-5-FINANCE.md`).
 *
 * Собирает [`FinanceService`](service.ts) из общего сервиса заказов и держит
 * **один** экземпляр кэша финансов на дерево. Смена базы даёт новый сервис
 * заказов, а значит и новый кэш — как у каталога, клиентов и рецептов.
 *
 * Кэш заказов при этом не пересоздаётся: финансовый слой только читает
 * репозитории из общего сервиса и не заводит второй доступ к БД. Связь
 * односторонняя — запись заказа или платёж помечают сводку и ряд устаревшими
 * через [`useInvalidateOrderWrites()`](hooks.ts:1), но снимки заказов
 * неприкосновенны (§1.2).
 */

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useOrdersService } from '@/features/orders/CompositionProvider';

import { createFinanceService } from './service';
import type { FinanceService } from './service';
import { createFinanceStore } from './store';
import type { FinanceStoreApi } from './store';

const FinanceServiceContext = createContext<FinanceService | null>(null);
const FinanceStoreContext = createContext<FinanceStoreApi | null>(null);

/** Делает сервис финансов и его кэш доступными хукам под деревом. */
export function FinanceServiceProvider({ children }: { children: ReactNode }) {
  const ordersService = useOrdersService();

  const service = useMemo(() => createFinanceService(ordersService), [ordersService]);
  const store = useMemo(() => createFinanceStore(service), [service]);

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

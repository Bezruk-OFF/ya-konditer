/**
 * React-провайдер клиентского слоя (этап 3).
 *
 * Собирает [`ClientsService`](service.ts) из общего сервиса заказов и держит
 * **один** экземпляр клиентского кэша на дерево. Здесь же живёт связь с
 * заказами (решение №11): провайдер подписан на `dataRevision` стора заказов,
 * и как только заказы публикуют изменение, клиентские выборки помечаются
 * устаревшими. Цикла импортов нет — модуль кэша заказов о клиентах не знает.
 */

import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';

import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';

import { createClientsService } from './service';
import type { ClientsService } from './service';
import { reconcileRemindersOnStartup } from './startupReconciliation';
import { createClientsStore } from './store';
import type { ClientsStoreApi } from './store';

const ClientsServiceContext = createContext<ClientsService | null>(null);
const ClientsStoreContext = createContext<ClientsStoreApi | null>(null);

/** Делает клиентский сервис и кэш доступными хукам под деревом. */
export function ClientsServiceProvider({ children }: { children: ReactNode }) {
  const ordersService = useOrdersService();
  const ordersStore = useOrdersStore();
  const ordersRevision = useStore(ordersStore, (state) => state.dataRevision);

  const service = useMemo(() => createClientsService(ordersService), [ordersService]);
  const store = useMemo(() => createClientsStore(service), [service]);

  // Решение №11: создание заказа и смена статуса инвалидируют список и карточку
  // клиента. Провайдер реагирует на ревизию заказов, а не на каждую мутацию:
  // вкладка «Заказы» публикует ревизию один раз на изменение.
  useEffect(() => {
    store.invalidateFromOrders(ordersRevision);
  }, [store, ordersRevision]);

  // Решение №10, пробел A: сверка сохранённых `notification_ids` с системным
  // расписанием после перезапуска. Провайдер монтируется уже внутри
  // `DatabaseProvider` (над готовой базой), поэтому момент подходящий — сервис
  // напоминаний ждёт базу, а не наоборот. Запуск идемпотентен на экземпляр
  // сервиса, поэтому повторные рендеры и StrictMode не создают лишних проходов.
  // На web/Node адаптер равен `null`: сверка лишь очищает неактуальные id и не
  // обращается к нативному API (см. `startupReconciliation.ts`).
  const reminders = service.reminders;
  useEffect(() => {
    void reconcileRemindersOnStartup(reminders);
  }, [reminders]);

  return (
    <ClientsServiceContext.Provider value={service}>
      <ClientsStoreContext.Provider value={store}>{children}</ClientsStoreContext.Provider>
    </ClientsServiceContext.Provider>
  );
}

/** Доступ к клиентскому сервису; ошибка заметнее пустых данных. */
export function useClientsService(): ClientsService {
  const service = useContext(ClientsServiceContext);
  if (service === null) throw new Error('useClientsService вызван вне ClientsServiceProvider');
  return service;
}

/** Доступ к клиентскому кэшу; ошибка заметнее пустых данных. */
export function useClientsStore(): ClientsStoreApi {
  const store = useContext(ClientsStoreContext);
  if (store === null) throw new Error('useClientsStore вызван вне ClientsServiceProvider');
  return store;
}

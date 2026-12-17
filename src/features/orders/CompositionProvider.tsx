/**
 * React-провайдер точки композиции.
 *
 * Собирает [`OrdersService`](service.ts) из экземпляра базы
 * ([`useDatabase()`](../../data/DatabaseProvider.tsx:79)) и общий стор
 * ([`createOrdersStore()`](store.ts)). Именно здесь живёт **один** экземпляр
 * стора на дерево: если бы его создавал каждый хук, разные хуки и экраны
 * работали бы с разными кэшами, и «Сегодня», «Календарь» и карточка перестали
 * бы видеть общий снимок.
 *
 * Сервис и стор мемоизируются от экземпляра базы: смена БД (повторное
 * открытие) даёт новый сервис, а вместе с ним новый стор — «кэш привязан
 * к экземпляру БД; при его смене сбрасывается» (§4).
 *
 * Тесты не используют этот компонент: они вызывают `createOrdersStore(service)`
 * напрямую с сервисом над `node:sqlite`, поэтому проверяются без React.
 */

import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useDatabase } from '@/data/DatabaseProvider';

import { createOrdersService } from './service';
import type { OrdersService } from './service';
import { reconcileOrderRemindersOnStartup } from './startupReconciliation';
import { createOrdersStore } from './store';
import type { OrdersStoreApi } from './store';

const OrdersServiceContext = createContext<OrdersService | null>(null);
const OrdersStoreContext = createContext<OrdersStoreApi | null>(null);

/** Делает сервис и общий стор заказов доступными хукам под деревом. */
export function OrdersServiceProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const service = useMemo(() => createOrdersService(db), [db]);
  const store = useMemo(() => createOrdersStore(service), [service]);

  // Этап 6, §7.3: сверка сохранённых `notification_ids` заказов с системным
  // расписанием после перезапуска. Провайдер монтируется уже над готовой базой,
  // поэтому момент подходящий. Запуск идемпотентен на экземпляр сервиса, поэтому
  // повторные рендеры и StrictMode не создают лишних проходов. На web/Node
  // адаптер равен `null`: сверка лишь очищает неактуальные id.
  const reminders = service.reminders;
  useEffect(() => {
    void reconcileOrderRemindersOnStartup(reminders);
  }, [reminders]);

  return (
    <OrdersServiceContext.Provider value={service}>
      <OrdersStoreContext.Provider value={store}>{children}</OrdersStoreContext.Provider>
    </OrdersServiceContext.Provider>
  );
}

/**
 * Доступ к сервису заказов из кода, которому нужны репозитории напрямую.
 *
 * Бросает ошибку вместо `null`: вызов без провайдера должен быть заметен,
 * а не молча показывать пустые данные.
 */
export function useOrdersService(): OrdersService {
  const service = useContext(OrdersServiceContext);

  if (service === null) {
    throw new Error('useOrdersService вызван вне OrdersServiceProvider');
  }

  return service;
}

/**
 * Доступ к общему стору заказов из хуков.
 *
 * Бросает ошибку вместо `null` по той же причине, что и `useOrdersService`.
 */
export function useOrdersStore(): OrdersStoreApi {
  const store = useContext(OrdersStoreContext);

  if (store === null) {
    throw new Error('useOrdersStore вызван вне OrdersServiceProvider');
  }

  return store;
}

/**
 * Точка композиции клиентского слоя (этап 3, §2–§6 `plans/STAGE-3-CLIENTS.md`).
 *
 * Модуль собирает репозитории из общего сервиса заказов, чтобы клиентский UI
 * работал с ними через один объект и не дублировал сборку `deps`.
 *
 * Слой заказов уже собирает общий сервис с базой и внедрёнными зависимостями
 * (`createId`, `now`). Клиентам нужны ещё адреса и реестры подсказок, которых
 * в сервисе заказов нет: вместо правки чужого модуля здесь из того же
 * экземпляра базы и тех же `deps` собираются недостающие репозитории. Так
 * `deps` остаются управляемыми в тестах, а модуль заказов не трогается.
 *
 * Сервис напоминаний собирается здесь же: он работает поверх репозитория
 * клиентов, и держать его рядом с композицией честнее, чем создавать в каждом
 * экране. Адаптер нативных уведомлений по-прежнему грузится лениво и только
 * в момент операции (см. [`notificationAdapter`](notificationAdapter.ts)).
 */

import { createAddressesRepository } from '@/data/repositories/addresses';
import type { AddressesRepository } from '@/data/repositories/addresses';
import { createPresetsRepository } from '@/data/repositories/presets';
import type { PresetsRepository } from '@/data/repositories/presets';

import type { OrdersService } from '@/features/orders/service';

import { createSignificantDateReminderService } from './notificationService';
import type { SignificantDateReminderService } from './notificationService';

/** Репозитории и сервисы, которыми пользуется клиентский UI. */
export interface ClientsService {
  /** Репозиторий клиентов заказов: карточка, контакты, значимые даты. */
  clients: OrdersService['clients'];
  /** Адресная книга клиента (§6). */
  addresses: AddressesRepository;
  /** Сохранённые названия значимых дат — источник подсказок (решение №8). */
  presets: PresetsRepository;
  /** Заказы клиента: вход статуса (решение №11) и истории (§3). */
  orders: OrdersService['orders'];
  /** Сервис напоминаний о значимых датах (§5). */
  reminders: SignificantDateReminderService;
}

/** Собирает клиентский сервис из общего сервиса заказов. */
export function createClientsService(service: OrdersService): ClientsService {
  return {
    clients: service.clients,
    addresses: createAddressesRepository(service.db, service.deps),
    presets: createPresetsRepository(service.db, service.deps),
    orders: service.orders,
    reminders: createSignificantDateReminderService(service.clients),
  };
}

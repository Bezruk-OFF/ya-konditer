/**
 * Запуск сверки напоминаний заказов при старте (этап 6, §7.3
 * `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Точная копия приёма клиентского
 * [`startupReconciliation.ts`](../clients/startupReconciliation.ts): обёртка
 * идемпотентна на экземпляр сервиса (`WeakSet`), повторный рендер провайдера и
 * StrictMode не создают второй проход, а ошибка сверки не всплывает наружу и не
 * срывает старт приложения.
 *
 * На web и в Node-тестах нативного модуля нет: адаптер равен `null`, и
 * [`reconcileAll`](notificationService.ts) тогда лишь очищает неактуальные
 * сохранённые id, не обращаясь к ОС. Вызов безопасен всегда.
 */

import type { OrderReminderService } from './notificationService';

/**
 * Сервисы, для которых сверка уже запускалась. `WeakSet` (а не `Set`) — чтобы
 * завершённый экземпляр сервиса не удерживался в памяти: новый сервис над новой
 * базой снова получит свой однократный проход.
 */
const started = new WeakSet<OrderReminderService>();

/**
 * Запускает сверку напоминаний заказов один раз на экземпляр сервиса.
 *
 * Возвращает промис завершения — тестам и вызывающему коду удобно дождаться
 * результата. Повторный вызов для того же сервиса (например, повторный рендер
 * провайдера) ничего не делает и не создаёт второй проход.
 *
 * Ошибки сверки намеренно проглатываются: сбой напоминаний не должен мешать
 * приложению работать.
 */
export function reconcileOrderRemindersOnStartup(service: OrderReminderService): Promise<void> {
  if (started.has(service)) return Promise.resolve();
  // Помечаем до `await`: параллельный вызов не должен запустить второй проход.
  started.add(service);

  return runSafely(service);
}

/** Выполняет сверку, не давая ошибке всплыть наружу. */
async function runSafely(service: OrderReminderService): Promise<void> {
  try {
    await service.reconcileAll();
  } catch (error) {
    console.error('[order-reminders] сверка напоминаний заказов при старте не удалась', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

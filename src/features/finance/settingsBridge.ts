/**
 * Мост инвалидации «настройки/заказы → финансы» (правка №3 EDIT-28).
 *
 * Разрыв, который закрывает модуль. Стор заказов владеет и снимком настроек
 * ([`setSetting()`](../orders/store.ts:573) пишет настройку и обновляет снимок),
 * и публикацией записи заказа/платежа ([`publish()`](../orders/store.ts:345)
 * повышает `dataRevision`), но о сторе финансов не знает: связь односторонняя
 * `features/finance → features/orders`. Кэш финансов об этих событиях не
 * узнавал, поэтому смена налоговых настроек (`tax_mode`/ставки/`tax_in_net_profit`
 * в ключ сводки не входят) и запись заказа/платежа не помечали сводку и ряд
 * устаревшими — экран «Финансы» держал старые суммы до перезагрузки.
 *
 * Мост делает **оба** события наблюдаемыми и в обоих случаях вызывает
 * существующий [`finance.invalidateOrderWrites()`](store.ts:405) — сводка
 * (`finance|summary|`) и ряд (`finance|series|`, включая `…|profit`) помечаются
 * устаревшими, чтобы смонтированный экран перечитал выборки без перезагрузки:
 *  - смена налоговых полей снимка (`tax_mode`, `tax_rate_individual`,
 *    `tax_rate_legal`, `tax_in_net_profit`);
 *  - публикация записи заказа/платежа (рост `dataRevision` стора заказов).
 *
 * Модуль React-независим: в тестах он собирается над двумя сторами поверх
 * одного стенда `node:sqlite` — как сторы собираются без устройства. За один
 * проход — не более одной инвалидации (оба признака могут совпасть). Сам
 * запросов мост не порождает: только пометка устаревания и `dataRevision++`.
 */

import type { OrdersStoreApi, OrdersStoreState } from '@/features/orders/store';

import type { FinanceStoreApi } from './store';

/** Подмножество снимка настроек, от которого зависят финансы. */
type TaxSettingsSlice = Pick<
  OrdersStoreState['settings'],
  'tax_mode' | 'tax_rate_individual' | 'tax_rate_legal' | 'tax_in_net_profit'
>;

/**
 * Изменились ли налоговые поля снимка настроек.
 *
 * Снимок обновляется на **каждой** записи (тема, лимит, подсказки), поэтому
 * сравниваются значения ровно тех полей, что входят во вход финансов и
 * отсутствуют в ключе кэша. `revenue_basis` сюда **не** входит: он уже в ключе,
 * его смена даёт другой ключ и реактивна по построению (§2 решение 6).
 */
export function taxSettingsChanged(prev: TaxSettingsSlice, next: TaxSettingsSlice): boolean {
  return (
    prev.tax_mode !== next.tax_mode ||
    prev.tax_rate_individual !== next.tax_rate_individual ||
    prev.tax_rate_legal !== next.tax_rate_legal ||
    prev.tax_in_net_profit !== next.tax_in_net_profit
  );
}

/**
 * Признак публикации записи заказа/платежа: `dataRevision` стора заказов
 * вырос (сигнал [`publish()`](../orders/store.ts:345), а не разбор поля).
 */
export function orderWritesPublished(prevRevision: number, nextRevision: number): boolean {
  return prevRevision !== nextRevision;
}

/**
 * Подписывает инвалидацию финансов на снимок настроек **и** публикации
 * стора заказов.
 *
 * Запоминает предыдущий снимок налоговых полей и предыдущее значение
 * `dataRevision`; на каждом обновлении стора заказов проверяет оба сигнала и
 * при срабатывании любого вызывает [`finance.invalidateOrderWrites()`](store.ts:405)
 * **не более одного раза** за проход. На нерелевантные изменения (тема, лимит,
 * подсказки, база выручки) и на обновления без роста `dataRevision` не
 * реагирует. Возвращает функцию отписки.
 */
export function subscribeFinanceInvalidation(deps: {
  orders: OrdersStoreApi;
  finance: FinanceStoreApi;
}): () => void {
  let previousSettings = deps.orders.getState().settings;
  let previousRevision = deps.orders.getState().dataRevision;

  return deps.orders.subscribe((state) => {
    const settingsChanged = taxSettingsChanged(previousSettings, state.settings);
    const ordersChanged = orderWritesPublished(previousRevision, state.dataRevision);

    previousSettings = state.settings;
    previousRevision = state.dataRevision;

    if (!settingsChanged && !ordersChanged) return;
    deps.finance.invalidateOrderWrites();
  });
}

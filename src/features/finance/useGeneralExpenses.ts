/**
 * Чтение общих расходов периода для экрана «Финансы» (этап 5, фаза 5.4, §7.2).
 *
 * Экран правит **общие** расходы периода (`expenses` без `order_id`): их
 * некому больше показать, а затраты заказов живут в карточке. Кэш финансов
 * хранит сводку, ряд и топы, но не строки общих расходов, поэтому список
 * читается напрямую у репозитория через [`useFinanceService()`](CompositionProvider.tsx:43).
 *
 * Модуль ничего не считает и не меняет чужой слой: он только читает строки
 * и перечитывает их, когда стор финансов помечает данные устаревшими
 * (`dataRevision` растёт после каждой мутации расхода — см.
 * [`store.ts`](store.ts:289), [`useSaveExpense()`](hooks.ts:274)).
 */

import { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';

import type { FinancePeriod } from '@/domain/finance';

import type { ExpenseView } from '@/data/repositories/expenses';

import { useFinanceService, useFinanceStore } from './CompositionProvider';

/** Состояние чтения списка общих расходов. */
export interface GeneralExpensesState {
  rows: ExpenseView[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  /** Первое чтение завершено: отличает «нет расходов» от «ещё грузим». */
  settled: boolean;
  reload: () => Promise<void>;
}

/**
 * Общие расходы периода (строки без `order_id`), отсортированные по дате.
 *
 * Перечитывается при смене периода и после каждой мутации расхода: стор
 * финансов помечает выборки устаревшими, а растущий `dataRevision` служит
 * триггером. Так добавленный общий расход сразу появляется в списке.
 */
export function useGeneralExpenses(period: FinancePeriod): GeneralExpensesState {
  const service = useFinanceService();
  const store = useFinanceStore();
  const revision = useStore(store, (state) => state.dataRevision);

  const [rows, setRows] = useState<ExpenseView[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [settled, setSettled] = useState(false);
  // Смена токена перезапускает чтение: ручное обновление без setState в эффекте.
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    // `setState` вызывается только в асинхронных колбэках, а не синхронно
    // в теле эффекта: иначе React ругается на каскадные рендеры.
    let active = true;
    void service.expenses
      .list({ from: period.from, to: period.to })
      .then((list) => {
        if (!active) return;
        // Только общие расходы: заказные строки правятся в карточке заказа.
        setRows(list.filter((row) => row.orderId === null));
        setError(null);
        setLoading(false);
        setSettled(true);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught);
        setLoading(false);
        setSettled(true);
      });

    return () => {
      active = false;
    };
  }, [service, period.from, period.to, revision, reloadToken]);

  const reload = useCallback((): Promise<void> => {
    setReloadToken((token) => token + 1);
    return Promise.resolve();
  }, []);

  return { rows, isLoading, isError: error !== null, error, settled, reload };
}

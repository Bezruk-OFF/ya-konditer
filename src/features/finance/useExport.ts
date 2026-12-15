/**
 * Хук экспорта данных экрана «Финансы» (этап 5, фаза 5.5, §7.4).
 *
 * Тонкая обёртка над [`exportFiles.ts`](exportFiles.ts:1): собирает зависимости
 * (сервис финансов, база для бэкапа, «сегодня» и выбранный период), защищает от
 * повторного запуска и переводит исход в строку-сообщение для интерфейса.
 *
 * Ни одной финансовой суммы здесь не считается: CSV и JSON строятся чистыми
 * функциями [`export.ts`](export.ts:1), а суммы берутся из домена. Результат
 * шаринга не является ошибкой приложения: отмена листа «Поделиться» или
 * недоступность шаринга дают понятную подсказку, а не падение экрана.
 */

import { useCallback, useRef, useState } from 'react';

import type { FinancePeriod, RevenueBasis } from '@/domain/finance';
import { today as localToday } from '@/lib/dates';

import { useOrdersService } from '@/features/orders/CompositionProvider';

import { useFinanceService } from './CompositionProvider';
import { exportBackupJson, exportOrdersCsv } from './exportFiles';

/** Какой экспорт выполняется прямо сейчас; `null` — простой. */
export type ExportKind = 'csv' | 'json';

/** Состояние экспорта для блока кнопок. */
export interface FinanceExportState {
  /** Идёт ли запись: блокирует кнопки и показывает индикатор. */
  busy: ExportKind | null;
  /** Сообщение об успехе (в том числе «файл готов, но шаринг недоступен»). */
  message: string | null;
  /** Сообщение об ошибке записи. */
  error: string | null;
  exportCsv(): Promise<void>;
  exportBackup(): Promise<void>;
}

/** Путь файла в каталоге документов для сообщения, если шаринг недоступен. */
function fileReadyMessage(fileName: string): string {
  return `Файл готов: ${fileName}. Откройте его в разделе «Файлы» или поделитесь им позже.`;
}

/** Создаёт действия экспорта для текущего периода и базы выручки. */
export function useFinanceExport(period: FinancePeriod, basis: RevenueBasis): FinanceExportState {
  const service = useFinanceService();
  const orders = useOrdersService();
  // Локальная календарная дата: имя файла бэкапа не должно «съезжать» на день
  // при смене часового пояса — правило работы с датами живёт в `dates.ts`.
  const today = localToday();

  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(
    async (kind: ExportKind, task: () => Promise<{ fileName: string; shared: boolean }>) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(kind);
      setMessage(null);
      setError(null);

      try {
        const result = await task();
        setMessage(
          result.shared
            ? 'Готово: выберите, куда отправить файл.'
            : fileReadyMessage(result.fileName),
        );
      } catch {
        // Ошибка касается только записи/шаринга: домен и снимки не тронуты.
        setError('Не удалось выгрузить файл. Проверьте свободное место и попробуйте ещё раз.');
      } finally {
        inFlight.current = false;
        setBusy(null);
      }
    },
    [],
  );

  const exportCsv = useCallback(async () => {
    await run('csv', () => exportOrdersCsv(service, period, basis, today));
  }, [run, service, period, basis, today]);

  const exportBackup = useCallback(async () => {
    await run('json', () => exportBackupJson(orders.db, today));
  }, [run, orders.db, today]);

  return { busy, message, error, exportCsv, exportBackup };
}

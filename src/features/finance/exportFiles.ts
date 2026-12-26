/**
 * Запись файлов экспорта и шаринг (этап 5, фаза 5.5, §7.4 `plans/STAGE-5-FINANCE.md`).
 *
 * Модуль отделён от чистого [`export.ts`](export.ts:1) намеренно: там —
 * построение содержимого (тестируемое без устройства), здесь — сбор данных из
 * репозиториев, запись файла в `documentDirectory` и передача через системный
 * лист «Поделиться». Так формат CSV и состав бэкапа проверяются Node-тестами,
 * а платформенный код остаётся тонким.
 *
 * API сверен по установленной версии `expo-file-system` 58 и `expo-sharing` 58
 * ([`AGENTS.md`](../../../AGENTS.md)): используется **новый** API `File`/`Paths`
 * (не legacy `FileSystem.*`). [`File.write()`](node_modules/expo-file-system/build/File.d.ts:1)
 * сам создаёт файл, если его нет, и пишет в UTF-8; [`Paths.document`](node_modules/expo-file-system/build/Paths.d.ts:16)
 * — каталог, не очищаемый системой. Шаринг — [`Sharing.shareAsync()`](node_modules/expo-sharing/build/Sharing.d.ts:12)
 * с проверкой [`isAvailableAsync()`](node_modules/expo-sharing/build/Sharing.d.ts:6).
 *
 * Отмена шаринга не является ошибкой: `shareAsync` завершается, когда
 * пользователь закрывает лист, и мы просто отдаём `shared: false`, не роняя
 * экран. Ошибка записи пробрасывается наверх — вызывающий код показывает
 * понятное сообщение.
 */

import { sql } from 'drizzle-orm';

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { calculateOrderBalance } from '@/domain/balance';
import type { FinanceOrder, FinancePeriod, RevenueBasis, RevenuePayment } from '@/domain/finance';
import { toDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

import type { AppDatabase } from '@/data/DatabaseProvider';
import type { OrderDetail } from '@/data/repositories/shared';

import type { FinanceService } from './service';
import { selectPeriodOrders } from './service';
import {
  BACKUP_TABLE_NAMES,
  buildBackupJson,
  buildOrdersCsv,
  type BackupRow,
  type OrderExportRow,
} from './export';

/** Результат экспорта: файл записан; `shared` — удалось ли открыть лист «Поделиться». */
export interface ExportFileResult {
  /** Имя файла в каталоге документов. */
  fileName: string;
  /** URI файла (`file://…`) для диагностики и повторного шаринга. */
  uri: string;
  /** Открылся ли системный лист. `false` — шаринг недоступен или отменён. */
  shared: boolean;
}

/** ISO-момент платежа в календарную дату `YYYY-MM-DD` (местное время). */
function isoToDateOnly(value: string): DateOnly {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? toDateOnly(new Date()) : toDateOnly(parsed);
}

/**
 * Карточка заказа → заказ домена финансов + платежи.
 *
 * Повторяет приведение из [`service.ts`](service.ts:76) намеренно: экспорт
 * работает поверх карточек, которые уже прочитал (чтобы не читать каждую
 * дважды), а отбор периода выполняет общий доменный
 * [`selectPeriodOrders()`](service.ts:129) — второй **арифметики** периода нет.
 */
function financeOrderFromDetail(detail: OrderDetail): {
  order: FinanceOrder;
  payments: RevenuePayment[];
} {
  const payments: RevenuePayment[] = detail.payments.map((payment) => ({
    orderId: detail.id,
    amount: payment.amount,
    paidAt: isoToDateOnly(payment.paidAt),
  }));

  const paidOn =
    payments.length === 0
      ? null
      : [...payments]
          .map((payment) => payment.paidAt)
          .sort()
          .at(-1)!;

  const order: FinanceOrder = {
    id: detail.id,
    clientId: detail.clientId,
    clientName: detail.client?.name ?? '',
    itemsAmount: detail.itemsAmount,
    discount: detail.discount,
    deliveryCost: detail.delivery.cost,
    dueDate: detail.dueDate,
    paidOn,
    customerType: detail.customerType,
    status: detail.status,
    items: detail.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      qty: item.qty,
      unitPrice: item.unitPrice,
      unit: item.unit, // НОВОЕ (EDIT-31): единица из снимка order_items.unit.
    })),
  };

  return { order, payments };
}

/**
 * Собирает строки CSV по заказам периода.
 *
 * Заказы отбираются по выбранной базе выручки тем же доменным правилом, что и
 * сводка, а суммы «оплачено» и «остаток» считает доменный
 * [`calculateOrderBalance()`](../../domain/balance.ts:90) — CSV и карточка
 * заказа не могут разойтись. `today` передаётся параметром ради
 * детерминированности: от него зависит только признак просрочки, не суммы.
 */
export async function collectOrderExportRows(
  service: FinanceService,
  period: FinancePeriod,
  basis: RevenueBasis,
  today: DateOnly,
): Promise<OrderExportRow[]> {
  const page = await service.orders.list({});

  const details = new Map<string, OrderDetail>();
  const orders: FinanceOrder[] = [];
  const payments: RevenuePayment[] = [];

  for (const row of page.rows) {
    const detail = await service.orders.getById(row.id);
    if (detail === null) continue;

    details.set(detail.id, detail);
    const mapped = financeOrderFromDetail(detail);
    orders.push(mapped.order);
    payments.push(...mapped.payments);
  }

  const periodOrders = selectPeriodOrders(orders, payments, period, basis);

  const rows: OrderExportRow[] = [];
  for (const order of periodOrders) {
    const detail = details.get(order.id);
    if (detail === undefined) continue;

    const balance = calculateOrderBalance(
      {
        totalAmount: detail.totalAmount,
        dueDate: detail.dueDate,
        payments: detail.payments.map((payment) => ({ amount: payment.amount })),
      },
      today,
    );

    rows.push({
      id: detail.id,
      clientName: detail.client?.name ?? '',
      dueDate: detail.dueDate,
      status: detail.status,
      items: detail.items.map((item) => ({ name: item.name, qty: item.qty })),
      deliveryCost: detail.delivery.cost,
      totalAmount: detail.totalAmount,
      paid: balance.paid,
      due: balance.due,
    });
  }

  return rows;
}

/** Читает ВСЕ таблицы схемы строками «как в базе» — вход бэкапа. */
export function readBackupTables(db: AppDatabase): Record<string, BackupRow[]> {
  const tables: Record<string, BackupRow[]> = {};

  for (const name of BACKUP_TABLE_NAMES) {
    // `SELECT *` отдаёт колонки в порядке определения таблицы — стабильный
    // порядок полей. Имя таблицы — идентификатор из схемы, не пользовательский
    // ввод, поэтому подстановка безопасна.
    tables[name] = db.all<BackupRow>(sql`SELECT * FROM ${sql.identifier(name)}`);
  }

  return tables;
}

/** Опции записи и шаринга файла. */
interface ShareOptions {
  mimeType: string;
  /** UTI для iOS; на Android игнорируется. */
  uti?: string;
  dialogTitle: string;
}

/**
 * Пишет текстовый файл в каталог документов и открывает лист «Поделиться».
 *
 * Запись — через новый API `File`/`Paths`: `write` создаёт файл при отсутствии
 * и перезаписывает существующий. Недоступный шаринг (например, на web) не
 * считается ошибкой — файл всё равно записан, а признак `shared` сообщает
 * вызывающему коду, показать ли подсказку о пути.
 */
async function writeAndShare(
  fileName: string,
  content: string,
  options: ShareOptions,
): Promise<ExportFileResult> {
  const file = new File(Paths.document, fileName);
  await file.write(content);

  if (!(await Sharing.isAvailableAsync())) {
    return { fileName, uri: file.uri, shared: false };
  }

  try {
    await Sharing.shareAsync(file.uri, {
      mimeType: options.mimeType,
      UTI: options.uti,
      dialogTitle: options.dialogTitle,
    });
    // Отмена пользователем тоже приходит сюда как успешное завершение: файл
    // создан, а «поделился или передумал» — не ошибка приложения.
    return { fileName, uri: file.uri, shared: true };
  } catch {
    return { fileName, uri: file.uri, shared: false };
  }
}

/** Имя CSV-файла по границам периода: «zakazy-2026-12-01_2026-12-31.csv». */
export function ordersCsvFileName(period: FinancePeriod): string {
  return `zakazy-${period.from}_${period.to}.csv`;
}

/** Имя файла бэкапа с датой выгрузки: «ya-konditer-backup-2026-12-15.json». */
export function backupJsonFileName(today: DateOnly): string {
  return `ya-konditer-backup-${today}.json`;
}

/**
 * Экспорт заказов периода в CSV: сбор → построение → запись → шаринг.
 * Бросает ошибку только если файл не удалось записать.
 */
export async function exportOrdersCsv(
  service: FinanceService,
  period: FinancePeriod,
  basis: RevenueBasis,
  today: DateOnly,
): Promise<ExportFileResult> {
  const rows = await collectOrderExportRows(service, period, basis, today);
  return writeAndShare(ordersCsvFileName(period), buildOrdersCsv(rows), {
    mimeType: 'text/csv',
    uti: 'public.comma-separated-values-text',
    dialogTitle: 'Экспорт заказов (CSV)',
  });
}

/**
 * Полный бэкап всех таблиц в JSON: чтение всех таблиц → построение → запись →
 * шаринг. `expenses` входит в перечень наравне с остальными (требование §7.4).
 */
export async function exportBackupJson(
  db: AppDatabase,
  today: DateOnly,
): Promise<ExportFileResult> {
  const tables = readBackupTables(db);
  const content = buildBackupJson({ tables }, { exportedAt: new Date().toISOString() });
  return writeAndShare(backupJsonFileName(today), content, {
    mimeType: 'application/json',
    uti: 'public.json',
    dialogTitle: 'Полный бэкап (JSON)',
  });
}

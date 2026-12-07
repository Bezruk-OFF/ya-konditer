/**
 * Общие модели чтения и сборка карточки заказа.
 *
 * Карточка собирается ровно одним реляционным запросом
 * (`db.query.orders.findFirst` с `with: { client, items, payments }`), поэтому
 * позиции и платежи не повторяются, как случилось бы в одном плоском наборе
 * с join'ами. Списочные запросы читают только нужные колонки и суммы платежей
 * пачкой — без N+1.
 *
 * Модели чтения (`OrderDetail`, `OrderSummary`) структурно удовлетворяют
 * [`BalanceOrder`](../../domain/balance.ts:45): у обеих есть `totalAmount`,
 * `dueDate` и `payments`. Это и есть «одно приведение к общему входу баланса»:
 * баланс считается в одном месте (`calculateOrderBalance`) поверх этих данных,
 * а не второй формулой в SQL или на экране.
 *
 * Позиции упорядочены по `position`, затем по `id`; платежи — от новых
 * к старым по `paidAt`, затем по `id`. Это стабильный порядок, не зависящий
 * от порядка строк в таблице.
 */

import { inArray } from 'drizzle-orm';

import type { DateOnly, IsoDateTime } from '@/lib/dates';
import type { Kopecks } from '@/domain/money';
import { lineTotalKopecks, sumKopecks } from '@/domain/money';
import type { OrderStatus } from '@/domain/orderStatus';

import { payments as paymentsTable } from '../schema';
import type {
  Client,
  CustomerType,
  Fulfillment,
  OrderItem,
  Payment,
  PaymentMethod,
  Unit,
} from '../schema';
import type { SqlExecutor } from './types';

/** Клиент в объёме карточки заказа. Архивный клиент остаётся видим. */
export interface OrderClientView {
    id: string;
    name: string;
    phone: string | null;
    messenger: string | null;
    customerType: CustomerType;
    note: string | null;
    tags: string[];
    /** Клиент в архиве: в старых заказах он всё равно показывается. */
    archived: boolean;
}

/** Позиция заказа с готовой суммой строки (округление один раз на строку). */
export interface OrderItemView {
    id: string;
    productId: string | null;
    name: string;
    qty: number;
    unit: Unit;
    unitPrice: Kopecks;
    unitCost: Kopecks;
    position: number;
    /** Сумма строки: `lineTotalKopecks(qty, unitPrice)`. */
    lineTotal: Kopecks;
}

/** Платёж в составе карточки. */
export interface OrderPaymentView {
    id: string;
    amount: Kopecks;
    paidAt: IsoDateTime;
    method: PaymentMethod;
    isPrepayment: boolean;
    note: string | null;
    createdAt: IsoDateTime;
}

/** Доставка в составе карточки. */
export interface OrderDeliveryView {
    addressId: string | null;
    addressText: string | null;
    windowFrom: string | null;
    windowTo: string | null;
    cost: Kopecks;
}

/** Полная карточка заказа. */
export interface OrderDetail {
    id: string;
    status: OrderStatus;
    clientId: string;
    /** Может быть `null`, только если клиент удалён (FK restrict это запрещает). */
    client: OrderClientView | null;
    dueDate: DateOnly;
    dueTime: string | null;
    fulfillment: Fulfillment;
    delivery: OrderDeliveryView;
    discount: Kopecks;
    itemsAmount: Kopecks;
    totalAmount: Kopecks;
    costSnapshot: Kopecks;
    customerType: CustomerType;
    note: string | null;
    notificationIds: string[];
    createdAt: IsoDateTime;
    updatedAt: IsoDateTime;
    completedAt: IsoDateTime | null;
    items: OrderItemView[];
    payments: OrderPaymentView[];
}

/** Сводка заказа для списков: имя клиента и суммы платежей отдельно друг от друга. */
export interface OrderSummary {
    id: string;
    status: OrderStatus;
    clientId: string;
    clientName: string;
    /** Архивный клиент остаётся видим в списках старых заказов. */
    clientArchived: boolean;
    dueDate: DateOnly;
    dueTime: string | null;
    fulfillment: Fulfillment;
    itemsAmount: Kopecks;
    discount: Kopecks;
    deliveryCost: Kopecks;
    /** Сохранённый итог заказа. */
    totalAmount: Kopecks;
    /** Суммы всех платежей отдельно: вход для `calculateOrderBalance`. */
    payments: { amount: Kopecks }[];
}

/** Страница результатов списка. Пустой список — успешный результат. */
export interface OrderPage {
    rows: OrderSummary[];
    hasMore: boolean;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Публичные типы входа репозиториев
 *
 * Имена фиксируют форму границы и не привязывают её к типам Drizzle:
 * замена адаптера на Supabase сохранит эти DTO.
 * ───────────────────────────────────────────────────────────────────────── */

/** Позиция заказа на входе создания. */
export interface CreateOrderItemInput {
  /** Ссылка на изделие каталога; может отсутствовать у разовой позиции. */
  productId?: string | null;
  name: string;
  qty: number;
  unit: Unit;
  /** Копейки за единицу. */
  unitPrice: Kopecks;
}

/** Данные доставки. При самовывозе очищаются репозиторием. */
export interface DeliveryInput {
  addressText: string;
  windowFrom?: string | null;
  windowTo?: string | null;
  cost?: Kopecks | null;
}

/** Платёж на входе предоплаты или доплаты. */
export interface AddPaymentInput {
  /** Положительная сумма в копейках. */
  amount: Kopecks;
  /** Момент фактического получения денег, ISO-8601 UTC. */
  paidAt: IsoDateTime;
  method: PaymentMethod;
  note?: string | null;
}

/** Вход создания заказа. */
export interface CreateOrderInput {
  clientId: string;
  items: CreateOrderItemInput[];
  dueDate: DateOnly;
  dueTime?: string | null;
  fulfillment: Fulfillment;
  delivery?: DeliveryInput | null;
  discount?: Kopecks | null;
  note?: string | null;
  /** Фактически полученный первый платёж; отсутствие — нет записи. */
  prepayment?: AddPaymentInput | null;
}

/** Направление сортировки по сроку. */
export type SortDirection = 'due_asc' | 'due_desc';

/** Фильтры списка заказов. */
export interface OrderFilters {
  /** Без ограничений по статусу передаётся `undefined`, а не пустой массив. */
  statuses?: OrderStatus[];
  /** Включительная нижняя граница срока выдачи. */
  dueFrom?: DateOnly;
  /** Включительная верхняя граница срока выдачи. */
  dueTo?: DateOnly;
  /** Поисковая строка: имя клиента или телефон. */
  query?: string;
  /** Сортировка по сроку. */
  sort?: SortDirection;
  /** Номер страницы с 1; при отсутствии — весь результат. */
  page?: number;
}

/** Подтверждённые значения оплаченного и остатка для предупреждения. */
export interface AcknowledgedBalance {
  paid: Kopecks;
  due: Kopecks;
}

/** Вход смены статуса. */
export interface ChangeStatusInput {
  to: OrderStatus;
  expectedStatus: OrderStatus;
  /** Подтверждение связано с конкретной попыткой перехода. */
  acknowledgedBalance?: AcknowledgedBalance | null;
}

/**
 * Итоги заказа по новому чистому расчёту §7: сумма округлённых строк минус
 * скидка плюс доставка. Используется и мастером, и репозиторием — одна формула.
 */
export function computeOrderTotals(
    items: readonly { qty: number; unitPrice: Kopecks }[],
    discount: Kopecks,
    deliveryCost: Kopecks,
): { itemsAmount: Kopecks; totalAmount: Kopecks } {
    const itemsAmount = sumKopecks(items.map((item) => lineTotalKopecks(item.qty, item.unitPrice)));

    return { itemsAmount, totalAmount: itemsAmount - discount + deliveryCost };
}

/** Разница сумм платежей как вход баланса: карточка и сводка дают одно число. */
export function paymentAmounts(payments: readonly { amount: Kopecks }[]): { amount: Kopecks }[] {
    return payments.map((payment) => ({ amount: payment.amount }));
}

/** Позиции: по порядковому номеру, затем по ID. */
function sortItems(items: readonly OrderItem[]): OrderItem[] {
    return [...items].sort((left, right) => {
        if (left.position !== right.position) return left.position - right.position;
        return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
}

/** Платежи: от новых к старым по моменту оплаты, затем по ID. */
function sortPayments(payments: readonly Payment[]): Payment[] {
    return [...payments].sort((left, right) => {
        if (left.paidAt !== right.paidAt) return left.paidAt < right.paidAt ? 1 : -1;
        return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
    });
}

/** Клиент карточки: архивный остаётся видим, но помечен. */
function mapClient(client: Client): OrderClientView {
    return {
        id: client.id,
        name: client.name,
        phone: client.phone,
        messenger: client.messenger,
        customerType: client.customerType,
        note: client.note,
        tags: client.tags ?? [],
        archived: client.archivedAt !== null,
    };
}

/**
 * Читает полную карточку заказа одним запросом.
 *
 * Отсутствие заказа — `null`, а не исключение: экран карточки показывает
 * «Заказ не найден». Ошибка чтения базой наружу не превращается в `null`.
 */
export function readOrderDetail(db: SqlExecutor, id: string): OrderDetail | null {
    const row = db.query.orders
        .findFirst({
            where: (orders, { eq }) => eq(orders.id, id),
            with: {
                client: true,
                items: true,
                payments: true,
            },
        })
        .sync();

    if (row === undefined) return null;

    return {
        id: row.id,
        status: row.status,
        clientId: row.clientId,
        client: row.client ? mapClient(row.client) : null,
        dueDate: row.dueDate,
        dueTime: row.dueTime,
        fulfillment: row.fulfillment,
        delivery: {
            addressId: row.deliveryAddressId,
            addressText: row.deliveryAddressText,
            windowFrom: row.deliveryWindowFrom,
            windowTo: row.deliveryWindowTo,
            cost: row.deliveryCost,
        },
        discount: row.discount,
        itemsAmount: row.itemsAmount,
        totalAmount: row.totalAmount,
        costSnapshot: row.costSnapshot,
        customerType: row.customerType,
        note: row.note,
        notificationIds: row.notificationIds ?? [],
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        completedAt: row.completedAt,
        items: sortItems(row.items).map((item) => ({
            id: item.id,
            productId: item.productId,
            name: item.name,
            qty: item.qty,
            unit: item.unit,
            unitPrice: item.unitPrice,
            unitCost: item.unitCost,
            position: item.position,
            lineTotal: lineTotalKopecks(item.qty, item.unitPrice),
        })),
        payments: sortPayments(row.payments).map((payment) => ({
            id: payment.id,
            amount: payment.amount,
            paidAt: payment.paidAt,
            method: payment.method,
            isPrepayment: payment.isPrepayment,
            note: payment.note,
            createdAt: payment.createdAt,
        })),
    };
}

/* ─────────────────────────────────────────────────────────────────────────
 * Поиск по имени и телефону
 *
 * Кандидаты нормализуются в адаптере, а не в SQL: SQLite `LIKE` не приводит
 * регистр кириллицы, поэтому «мария» не нашла бы «Марию». Совпадение по имени —
 * подстрока без учёта регистра; по телефону — только по цифрам (запрос из одной
 * пунктуации телефон не ищет).
 * ───────────────────────────────────────────────────────────────────────── */

/** Нормализованный поиск: привёденный к нижнему регистру текст и его цифры. */
export interface NormalizedSearch {
  text: string;
  digits: string;
}

/** Приводит строку поиска к нижнему регистру и извлекает цифры телефона. */
export function normalizeSearch(query: string): NormalizedSearch {
  const text = query.trim().toLowerCase();
  return { text, digits: text.replace(/\D+/g, '') };
}

/** Оставляет только цифры телефона — для сравнения без разделителей. */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D+/g, '');
}

/** Совпадает ли запись с поисковым запросом по имени или телефону. */
export function matchesNameOrPhone(
  name: string,
  phone: string | null | undefined,
  query: NormalizedSearch,
): boolean {
  if (query.text === '') return true;
  if (name.toLowerCase().includes(query.text)) return true;

  // Для поиска по телефону требуются цифры: пунктуация сама по себе не совпадение.
  if (query.digits.length > 0 && phoneDigits(phone).includes(query.digits)) return true;

  return false;
}

/** Строка отчётного списка: только нужные колонки заказа и имя клиента. */
export interface OrderListRow {
    id: string;
    clientId: string;
    status: OrderStatus;
    dueDate: DateOnly;
    dueTime: string | null;
    fulfillment: Fulfillment;
    itemsAmount: Kopecks;
    discount: Kopecks;
    deliveryCost: Kopecks;
    totalAmount: Kopecks;
    clientName: string;
    clientArchivedAt: string | null;
}

/**
 * Подгружает суммы платежей пачкой по списку ID.
 *
 * Именно пачкой, а не запросом на каждую карточку: иначе список из 50 заказов
 * сделал бы 50 запросов (N+1). Пустой список ID даёт пустую карту без запроса.
 */
export function readPaymentAmountsByOrder(
    db: SqlExecutor,
    orderIds: readonly string[],
): Map<string, { amount: Kopecks }[]> {
    const result = new Map<string, { amount: Kopecks }[]>();
    if (orderIds.length === 0) return result;

    for (const id of orderIds) result.set(id, []);

    // Инъекции нет: значения передаются параметрами через `inArray`.
    const rows = db
        .select({ orderId: paymentsTable.orderId, amount: paymentsTable.amount })
        .from(paymentsTable)
        .where(inArray(paymentsTable.orderId, [...orderIds]))
        .all();

    for (const row of rows) {
        result.get(row.orderId)?.push({ amount: row.amount });
    }

    return result;
  }

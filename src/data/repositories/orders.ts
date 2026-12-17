/**
 * Репозиторий заказов: чтение карточки и списка, создание, смена статуса.
 *
 * Контракт из §2 `plans/STAGE-2-ORDERS.md`:
 *
 * - [`orders.getById(id): Promise<OrderDetail | null>`](orders.ts)
 * - [`orders.list(filters): Promise<OrderPage>`](orders.ts)
 * - [`orders.create(input): Promise<OrderDetail>`](orders.ts)
 * - [`orders.changeStatus(id, input): Promise<OrderDetail>`](orders.ts)
 *
 * Все методы асинхронны, хотя драйвер `expo-sqlite` синхронный: это часть
 * контракта, чтобы будущий сетевой адаптер Supabase сохранил сигнатуры и
 * семантику атомарных операций, а не только их вид.
 *
 * Ключевые инварианты (§2.2):
 *
 * - заказ, позиции и первый платёж пишутся одной транзакцией с известными
 *   заранее ключами; ошибка любой вставки откатывает весь заказ;
 * - итоги считает общий чистый расчёт §7 над доменными примитивами, вход
 *   не принимает готовые итоги;
 * - смена статуса перечитывает заказ и платежи в транзакции, проверяет
 *   ожидаемый статус и баланс; предупреждение подтверждается явно и привязано
 *   к конкретной попытке перехода.
 */

import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { ZodError } from 'zod';

import { calculateOrderBalance } from '@/domain/balance';
import { sumKopecks } from '@/domain/money';
import {
  assertSimpleTransitionAllowed,
  checkSimpleTransition,
  transitionContextFromBalance,
} from '@/domain/orderStatus';
import { today } from '@/lib/dates';

import { clientAddresses, clients, orderItems, orders, payments, products } from '../schema';
import {
  computeOrderCost,
  computeOrderTotals,
  readOrderDetail,
  readPaymentAmountsByOrder,
} from './shared';
import type {
  AcknowledgedBalance,
  ChangeStatusInput,
  CreateOrderInput,
  OrderDetail,
  OrderFilters,
  OrderPage,
  OrderReminderRow,
  OrderSummary,
} from './shared';
import { acknowledgementError, conflictError, notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { changeStatusSchema, createOrderSchema, notificationIdsSchema } from './validation';

/** Размер страницы списка «Заказов». */
export const ORDERS_PAGE_SIZE = 50;

/** Публичный контракт репозитория заказов. */
export interface OrdersRepository {
  getById(id: string): Promise<OrderDetail | null>;
  list(filters?: OrderFilters): Promise<OrderPage>;
  create(input: CreateOrderInput): Promise<OrderDetail>;
  changeStatus(id: string, input: ChangeStatusInput): Promise<OrderDetail>;
  /**
   * Записывает идентификаторы напоминаний заказа (этап 6, §8.1). Служебная
   * колонка `notification_ids`; снимки и текущие поля заказа не трогает.
   */
  setNotificationIds(id: string, notificationIds: string[]): Promise<void>;
  /** Все заказы в объёме сверки напоминаний, включая терминальные (§8.1). */
  listForReminders(): Promise<OrderReminderRow[]>;
}

/** Преобразует ошибку Zod в ошибку репозитория с кодом `validation`. */
function parseOrThrow<T>(parse: () => T, message: string): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError(message, error.issues);
    }
    throw error;
  }
}

/**
 * Создаёт репозиторий заказов.
 *
 * `deps` внедряются, а не импортируются напрямую: `expo-crypto` и системные
 * часы недоступны в Node-тестах, и по приёмке этапа 2 «время и ID в тестах
 * управляемы». В приложении передаются [`createId()`](../../lib/ids.ts:24)
 * и `() => new Date().toISOString()`.
 */
export function createOrdersRepository(db: SqlExecutor, deps: RepositoryDeps): OrdersRepository {
  function buildSummary(
    row: {
      id: string;
      clientId: string;
      status: OrderSummary['status'];
      dueDate: string;
      dueTime: string | null;
      fulfillment: OrderSummary['fulfillment'];
      itemsAmount: number;
      discount: number;
      deliveryCost: number;
      totalAmount: number;
      clientName: string;
      clientArchivedAt: string | null;
    },
    paymentRows: { amount: number }[],
  ): OrderSummary {
    return {
      id: row.id,
      status: row.status,
      clientId: row.clientId,
      clientName: row.clientName,
      clientArchived: row.clientArchivedAt !== null,
      dueDate: row.dueDate,
      dueTime: row.dueTime,
      fulfillment: row.fulfillment,
      itemsAmount: row.itemsAmount,
      discount: row.discount,
      deliveryCost: row.deliveryCost,
      totalAmount: row.totalAmount,
      payments: paymentRows,
    };
  }

  return {
    async getById(id) {
      return readOrderDetail(db, id);
    },

    async list(filters = {}) {
      const conditions = [];

      // Без ограничений по статусу передаётся отсутствующий фильтр, а не пустой
      // массив: пустой массив означал бы «ни одного статуса» и дал бы пустоту.
      if (filters.statuses !== undefined && filters.statuses.length === 0) {
        return { rows: [], hasMore: false };
      }
      if (filters.statuses !== undefined) {
        conditions.push(inArray(orders.status, filters.statuses));
      }
      // Границы срока выдачи включительные — выполняются в БД.
      if (filters.dueFrom !== undefined) conditions.push(gte(orders.dueDate, filters.dueFrom));
      if (filters.dueTo !== undefined) conditions.push(lte(orders.dueDate, filters.dueTo));

      const direction = filters.sort === 'due_desc' ? desc : asc;

      const baseRows = db
        .select({
          id: orders.id,
          clientId: orders.clientId,
          status: orders.status,
          dueDate: orders.dueDate,
          dueTime: orders.dueTime,
          fulfillment: orders.fulfillment,
          itemsAmount: orders.itemsAmount,
          discount: orders.discount,
          deliveryCost: orders.deliveryCost,
          totalAmount: orders.totalAmount,
          clientName: clients.name,
          clientPhone: clients.phone,
          clientArchivedAt: clients.archivedAt,
        })
        .from(orders)
        .innerJoin(clients, eq(orders.clientId, clients.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          direction(orders.dueDate),
          // Без времени — после назначенного времени: срок весь день остаётся
          // валидным, и «пораньше» здесь честнее, чем «когда-нибудь».
          sql`CASE WHEN ${orders.dueTime} IS NULL THEN 1 ELSE 0 END`,
          direction(orders.dueTime),
          asc(orders.id),
        )
        .all();

      // Поиск применяется ДО разбиения на страницы: иначе на первой странице
      // могло бы не оказаться совпадений, лежащих дальше.
      const normalized = normalizeFilterQuery(filters.query);
      const filtered =
        normalized.text === ''
          ? baseRows
          : baseRows.filter((row) =>
              matchesFilterQuery(row.clientName, row.clientPhone, normalized),
            );

      const page = filters.page;
      let pageRows = filtered;
      let hasMore = false;

      if (page !== undefined) {
        const start = Math.max(0, (page - 1) * ORDERS_PAGE_SIZE);
        pageRows = filtered.slice(start, start + ORDERS_PAGE_SIZE);
        hasMore = filtered.length > start + ORDERS_PAGE_SIZE;
      }

      // Суммы платежей читаются только для возвращаемых строк — пачкой.
      const amounts = readPaymentAmountsByOrder(
        db,
        pageRows.map((row) => row.id),
      );

      return {
        rows: pageRows.map((row) => buildSummary(row, amounts.get(row.id) ?? [])),
        hasMore,
      };
    },

    async create(input) {
      const parsed = parseOrThrow(
        () => createOrderSchema.parse(input),
        'Некорректные данные заказа',
      );

      // Существование и неархивность выбранного клиента проверяет репозиторий.
      const client = db.select().from(clients).where(eq(clients.id, parsed.clientId)).get();

      if (client === undefined) throw notFoundError('Клиент не найден');
      if (client.archivedAt !== null) throw validationError('Клиент в архиве');

      // Разовая позиция может не ссылаться на изделие; если ссылается —
      // изделие должно существовать и быть неархивным.
      for (const item of parsed.items) {
        if (item.productId === undefined || item.productId === null) continue;

        const product = db
          .select({ id: products.id, archivedAt: products.archivedAt })
          .from(products)
          .where(eq(products.id, item.productId))
          .get();

        if (product === undefined) throw notFoundError(`Изделие не найдено: ${item.productId}`);
        if (product.archivedAt !== null) throw validationError('Изделие в архиве');
      }

      // При самовывозе поля доставки очищаются, её цена 0.
      const isDelivery = parsed.fulfillment === 'delivery';
      const delivery = isDelivery ? (parsed.delivery ?? null) : null;
      const deliveryCost = isDelivery ? (delivery?.cost ?? 0) : 0;
      const discount = parsed.discount ?? 0;

      // Ссылку на адрес книги принимаем, только если адрес принадлежит тому же
      // клиенту: иначе заказ ссылался бы на чужую запись. Текст адреса всё
      // равно фиксируется снимком — правка книги не переписывает заказ
      // (решение №9, §13 `plans/PLAN.md`).
      let deliveryAddressId: string | null = null;
      if (delivery?.addressId !== undefined && delivery.addressId !== null) {
        const address = db
          .select({ clientId: clientAddresses.clientId })
          .from(clientAddresses)
          .where(eq(clientAddresses.id, delivery.addressId))
          .get();
        if (address === undefined || address.clientId !== parsed.clientId) {
          throw notFoundError('Адрес доставки не найден у этого клиента');
        }
        deliveryAddressId = delivery.addressId;
      }

      // Итоги считает общий чистый расчёт §7, вход их не принимает.
      const totals = computeOrderTotals(parsed.items, discount, deliveryCost);

      // Себестоимость заказа — снимок `orders.cost_snapshot`. Считается тем же
      // целочисленным способом, что и авто-себестоимость маржи (этап 3, §7):
      // округление один раз на строку, чтобы ручной снимок и `Σ (qty × unit_cost)`
      // сходились копейка в копейку.
      const costSnapshot = computeOrderCost(parsed.items);

      const orderId = deps.createId();
      const timestamp = deps.now();

      // Заказ, позиции и первый платёж — одной транзакцией с известными
      // заранее ключами. Ошибка любой вставки откатывает весь заказ.
      db.transaction((tx) => {
        tx.insert(orders)
          .values({
            id: orderId,
            clientId: parsed.clientId,
            // Новый заказ создаётся сразу «В работе» (§2.2, простой
            // режим статусов): репозиторий пишет статус явно, не
            // полагаясь на SQL-дефолт `new`.
            status: 'in_progress',
            dueDate: parsed.dueDate,
            dueTime: parsed.dueTime ?? null,
            fulfillment: parsed.fulfillment,
            deliveryAddressId,
            deliveryAddressText: isDelivery ? (delivery?.addressText ?? null) : null,
            deliveryWindowFrom: isDelivery ? (delivery?.windowFrom ?? null) : null,
            deliveryWindowTo: isDelivery ? (delivery?.windowTo ?? null) : null,
            deliveryCost,
            discount,
            itemsAmount: totals.itemsAmount,
            totalAmount: totals.totalAmount,
            // Снимок себестоимости фиксируется вместе с заказом (этап 3).
            costSnapshot,
            // Снимок типа клиента — фиксируется при оформлении.
            customerType: client.customerType,
            // Необязательный снимок повода на момент оформления (решение №7);
            // пустое значение схема сводит к `null`.
            reason: parsed.reason ?? null,
            note: parsed.note ?? null,
            notificationIds: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            completedAt: null,
          })
          .run();

        parsed.items.forEach((item, index) => {
          tx.insert(orderItems)
            .values({
              id: deps.createId(),
              orderId,
              productId: item.productId ?? null,
              name: item.name,
              qty: item.qty,
              unit: item.unit,
              unitPrice: item.unitPrice,
              // Ручная себестоимость за единицу (этап 3); отсутствие — 0.
              unitCost: item.unitCost ?? 0,
              position: index,
              createdAt: timestamp,
            })
            .run();
        });

        if (parsed.prepayment !== undefined && parsed.prepayment !== null) {
          tx.insert(payments)
            .values({
              id: deps.createId(),
              orderId,
              amount: parsed.prepayment.amount,
              paidAt: parsed.prepayment.paidAt,
              method: parsed.prepayment.method,
              // Первый платёж отмечен как предоплата.
              isPrepayment: true,
              note: parsed.prepayment.note ?? null,
              createdAt: timestamp,
            })
            .run();
        }
      });

      const created = readOrderDetail(db, orderId);
      if (created === null) throw notFoundError('Заказ не найден после создания');
      return created;
    },

    async changeStatus(id, input) {
      const parsed = parseOrThrow(
        () => changeStatusSchema.parse(input),
        'Некорректные данные смены статуса',
      );

      db.transaction((tx) => {
        const order = tx
          .select({
            status: orders.status,
            totalAmount: orders.totalAmount,
            dueDate: orders.dueDate,
            completedAt: orders.completedAt,
          })
          .from(orders)
          .where(eq(orders.id, id))
          .get();

        if (order === undefined) throw notFoundError('Заказ не найден');

        // Ожидаемый статус связан с конкретной попыткой: пока экран показывал
        // предупреждение, состояние могло измениться в другом месте.
        if (order.status !== parsed.expectedStatus) {
          throw conflictError('Статус заказа изменился, обновите данные');
        }

        // Перечитываем платежи и считаем актуальный баланс той же доменной
        // формулой, что и карточка — иначе предупреждение разошлось бы с ней.
        const paymentRows = tx
          .select({ amount: payments.amount })
          .from(payments)
          .where(eq(payments.orderId, id))
          .all();

        const balance = calculateOrderBalance(
          { totalAmount: order.totalAmount, dueDate: order.dueDate, payments: paymentRows },
          today(),
        );
        const context = transitionContextFromBalance(balance);

        try {
          assertSimpleTransitionAllowed(order.status, parsed.to, context);
        } catch (error) {
          throw conflictError(error instanceof Error ? error.message : 'Недопустимый переход');
        }

        // assert запрещает недопустимые переходы, но не подтверждает
        // предупреждение. Для предупреждения используется checkSimpleTransition:
        // если подтверждения нет или суммы изменились — возвращаем актуальное
        // предупреждение и статус не пишем.
        const check = checkSimpleTransition(order.status, parsed.to, context);
        if (check.warning !== undefined) {
          const acknowledged = isAcknowledged(parsed.acknowledgedBalance ?? null, balance);
          if (!acknowledged) {
            throw acknowledgementError('Требуется подтверждение перехода', {
              to: parsed.to,
              warning: check.warning,
              balance: { paid: balance.paid, due: balance.due },
            });
          }
        }

        const timestamp = deps.now();
        tx.update(orders)
          .set({
            status: parsed.to,
            // Момент выдачи пишется только при переходе в «Выдан»; при прочих
            // переходах он не выставляется.
            completedAt: parsed.to === 'delivered' ? timestamp : order.completedAt,
            // При каждой смене обновляется момент изменения заказа.
            updatedAt: timestamp,
          })
          .where(eq(orders.id, id))
          .run();
      });

      const updated = readOrderDetail(db, id);
      if (updated === null) throw notFoundError('Заказ не найден после смены статуса');
      return updated;
    },

    async setNotificationIds(id, notificationIds) {
      const parsed = parseOrThrow(
        () => notificationIdsSchema.parse(notificationIds),
        'Некорректные идентификаторы уведомлений',
      );

      // Существование заказа проверяется явно: обновление «в никуда» иначе
      // молча завершилось бы успешно, и осиротевшее уведомление осталось бы.
      const existing = db.select({ id: orders.id }).from(orders).where(eq(orders.id, id)).get();

      if (existing === undefined) throw notFoundError('Заказ не найден');

      db.update(orders)
        .set({ notificationIds: parsed, updatedAt: deps.now() })
        .where(eq(orders.id, id))
        .run();
    },

    async listForReminders() {
      // Читаем все заказы, включая выданные и отменённые: сверка сама решает,
      // кому напоминания положены, — выборка не должна скрывать терминальные.
      const rows = db
        .select({
          id: orders.id,
          status: orders.status,
          dueDate: orders.dueDate,
          dueTime: orders.dueTime,
          clientName: clients.name,
          notificationIds: orders.notificationIds,
        })
        .from(orders)
        .innerJoin(clients, eq(orders.clientId, clients.id))
        .orderBy(asc(orders.dueDate), asc(orders.id))
        .all();

      // Суммы платежей читаются пачкой по всем заказам — без N+1.
      const amounts = readPaymentAmountsByOrder(
        db,
        rows.map((row) => row.id),
      );

      return rows.map((row) => ({
        id: row.id,
        status: row.status,
        dueDate: row.dueDate,
        dueTime: row.dueTime,
        clientName: row.clientName,
        paid: sumKopecks((amounts.get(row.id) ?? []).map((payment) => payment.amount)),
        notificationIds: row.notificationIds ?? [],
      }));
    },
  };
}

/** Подтверждение совпадает с актуальным балансом текущей попытки. */
function isAcknowledged(
  acknowledged: AcknowledgedBalance | null,
  balance: { paid: number; due: number },
): boolean {
  if (acknowledged === null) return false;
  return acknowledged.paid === balance.paid && acknowledged.due === balance.due;
}

/** Нормализация поисковой строки заказов. */
function normalizeFilterQuery(query: string | undefined): { text: string; digits: string } {
  const text = (query ?? '').trim().toLowerCase();
  return { text, digits: text.replace(/\D+/g, '') };
}

/** Совпадение по имени клиента (подстрока) или телефону (только цифры). */
function matchesFilterQuery(
  name: string,
  phone: string | null,
  query: { text: string; digits: string },
): boolean {
  if (name.toLowerCase().includes(query.text)) return true;
  if (query.digits.length > 0 && (phone ?? '').replace(/\D+/g, '').includes(query.digits)) {
    return true;
  }
  return false;
}

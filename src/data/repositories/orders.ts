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
import {
  assertSimpleTransitionAllowed,
  canEditField,
  checkSimpleTransition,
  orderEditPolicy,
  transitionContextFromBalance,
} from '@/domain/orderStatus';
import type { OrderEditField } from '@/domain/orderStatus';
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
  CreateOrderItemInput,
  DeliveryInput,
  OrderDetail,
  OrderFilters,
  OrderPage,
  OrderReminderRow,
  OrderSummary,
  UpdateOrderInput,
} from './shared';
import { acknowledgementError, conflictError, notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import {
  changeStatusSchema,
  createOrderSchema,
  notificationIdsSchema,
  updateOrderSchema,
} from './validation';

/** Размер страницы списка «Заказов». */
export const ORDERS_PAGE_SIZE = 50;

/** Публичный контракт репозитория заказов. */
export interface OrdersRepository {
  getById(id: string): Promise<OrderDetail | null>;
  list(filters?: OrderFilters): Promise<OrderPage>;
  create(input: CreateOrderInput): Promise<OrderDetail>;
  changeStatus(id: string, input: ChangeStatusInput): Promise<OrderDetail>;
  /**
   * Обновляет заказ (правка №1). Отсутствующий ключ — «не менять»: срок, повод,
   * заметку, доставку, состав и скидку. Итоги и себестоимость пересчитывает
   * репозиторий, статус, платежи, `createdAt`, `completedAt` и `notificationIds`
   * не трогаются (снимок себестоимости — только вслед за составом).
   */
  update(id: string, input: UpdateOrderInput): Promise<OrderDetail>;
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
            // Напоминание нового заказа — выключено (правка №9, EDIT-9 §4):
            // пишем явное `false`, не полагаясь на SQL-дефолт `true` миграции
            // 0008. Напоминание — осознанное действие и включается в карточке.
            reminderEnabled: false,
            // Время напоминания не задано — домен подставит дефолт 12:00
            // (правка №15 EDIT-20).
            reminderTime: parsed.reminderTime ?? null,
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

    async update(id, input) {
      // 1. Парсинг патча: форма и типы полей. Отсутствующий ключ — «не менять».
      const parsed = parseOrThrow(
        () => updateOrderSchema.parse(input),
        'Некорректные данные заказа',
      );

      const itemsChanged = parsed.items !== undefined;
      const dueChanged = parsed.dueDate !== undefined || parsed.dueTime !== undefined;
      const deliveryTouched = parsed.fulfillment !== undefined || parsed.delivery !== undefined;
      const discountChanged = parsed.discount !== undefined;

      db.transaction((tx) => {
        // 2. Чтение текущего заказа. Нет заказа — not_found.
        const order = tx
          .select({
            status: orders.status,
            clientId: orders.clientId,
            dueDate: orders.dueDate,
            dueTime: orders.dueTime,
            fulfillment: orders.fulfillment,
            deliveryAddressId: orders.deliveryAddressId,
            deliveryAddressText: orders.deliveryAddressText,
            deliveryWindowFrom: orders.deliveryWindowFrom,
            deliveryWindowTo: orders.deliveryWindowTo,
            deliveryCost: orders.deliveryCost,
            discount: orders.discount,
            reason: orders.reason,
            note: orders.note,
            costSnapshot: orders.costSnapshot,
          })
          .from(orders)
          .where(eq(orders.id, id))
          .get();

        if (order === undefined) throw notFoundError('Заказ не найден');

        // 3. Политика редактирования: правило домена читается из сохранённого
        // статуса, поэтому запретную правку нельзя «обойти» через экран.
        const policy = orderEditPolicy(order.status);
        if (!policy.editable) {
          throw conflictError(policy.reason ?? 'Редактирование закрыто');
        }

        const remindersChanged =
          parsed.reminderEnabled !== undefined ||
          parsed.reminderDaysBefore !== undefined ||
          parsed.reminderTime !== undefined;

        const presentFields: OrderEditField[] = [];
        if (itemsChanged) presentFields.push('items');
        if (dueChanged) presentFields.push('due');
        if (deliveryTouched) presentFields.push('delivery');
        if (discountChanged) presentFields.push('discount');
        if (parsed.reason !== undefined) presentFields.push('reason');
        if (parsed.note !== undefined) presentFields.push('note');
        if (remindersChanged) presentFields.push('reminders');

        for (const field of presentFields) {
          if (!canEditField(policy, field)) {
            throw conflictError('После выдачи можно изменить только повод и заметку');
          }
        }

        // 4. Эффективные значения «текущее + патч».
        //
        // Текущие позиции читаются всегда, когда состав не меняется: полное
        // состояние нужно и для пересчёта итогов (при правке скидки/доставки),
        // и для проверки тем же `createOrderSchema`, что и создание.
        const currentItems: CreateOrderItemInput[] = itemsChanged
          ? []
          : tx
              .select({
                productId: orderItems.productId,
                name: orderItems.name,
                qty: orderItems.qty,
                unit: orderItems.unit,
                unitPrice: orderItems.unitPrice,
                unitCost: orderItems.unitCost,
              })
              .from(orderItems)
              .where(eq(orderItems.orderId, id))
              .orderBy(asc(orderItems.position), asc(orderItems.id))
              .all();

        const items: CreateOrderItemInput[] = itemsChanged ? (parsed.items ?? []) : currentItems;

        const fulfillment = parsed.fulfillment ?? order.fulfillment;
        const isDelivery = fulfillment === 'delivery';

        let delivery: DeliveryInput | null = null;
        if (isDelivery) {
          if (parsed.delivery !== undefined && parsed.delivery !== null) {
            delivery = parsed.delivery;
          } else if (parsed.delivery === null) {
            // Явный `null` очищает блок доставки; для доставки это даст ошибку
            // валидации ниже — как и при создании.
            delivery = null;
          } else {
            delivery = {
              addressId: order.deliveryAddressId,
              addressText: order.deliveryAddressText ?? '',
              windowFrom: order.deliveryWindowFrom,
              windowTo: order.deliveryWindowTo,
              cost: order.deliveryCost,
            };
          }
        }
        const deliveryCost = isDelivery ? (delivery?.cost ?? 0) : 0;
        const discount = discountChanged ? (parsed.discount ?? 0) : order.discount;
        const reason = parsed.reason !== undefined ? parsed.reason : order.reason;
        const note = parsed.note !== undefined ? parsed.note : order.note;

        // 5. Валидация справочников: новые позиции ссылаются на неархивные
        // изделия, адрес доставки принадлежит тому же клиенту.
        if (itemsChanged) {
          for (const item of items) {
            if (item.productId === undefined || item.productId === null) continue;

            const product = tx
              .select({ id: products.id, archivedAt: products.archivedAt })
              .from(products)
              .where(eq(products.id, item.productId))
              .get();

            if (product === undefined) throw notFoundError(`Изделие не найдено: ${item.productId}`);
            if (product.archivedAt !== null) throw validationError('Изделие в архиве');
          }
        }

        if (deliveryTouched && delivery?.addressId !== undefined && delivery.addressId !== null) {
          const address = tx
            .select({ clientId: clientAddresses.clientId })
            .from(clientAddresses)
            .where(eq(clientAddresses.id, delivery.addressId))
            .get();
          if (address === undefined || address.clientId !== order.clientId) {
            throw notFoundError('Адрес доставки не найден у этого клиента');
          }
        }

        // Кросс-полевые инварианты проверяются тем же `createOrderSchema`, что и
        // создание: одна точка правды (скидка ≤ суммы позиций; непустой адрес
        // для доставки; окно целиком или отсутствует, начало раньше конца).
        const fullInput = {
          clientId: order.clientId,
          items,
          dueDate: parsed.dueDate ?? order.dueDate,
          dueTime: parsed.dueTime !== undefined ? parsed.dueTime : order.dueTime,
          fulfillment,
          delivery,
          discount,
          reason,
          note,
        };
        parseOrThrow(() => createOrderSchema.parse(fullInput), 'Некорректные данные заказа');

        // 6. Пересчёт итогов и снимка себестоимости.
        const totals = computeOrderTotals(items, discount, deliveryCost);
        const costSnapshot = itemsChanged ? computeOrderCost(items) : order.costSnapshot;

        // 7. Запись: только присутствующие поля плюс `updatedAt`.
        const timestamp = deps.now();
        const patch: Partial<typeof orders.$inferInsert> = { updatedAt: timestamp };

        if (parsed.dueDate !== undefined) patch.dueDate = parsed.dueDate;
        if (parsed.dueTime !== undefined) patch.dueTime = parsed.dueTime;
        if (discountChanged) patch.discount = discount;
        if (parsed.reason !== undefined) patch.reason = reason;
        if (parsed.note !== undefined) patch.note = note;
        // Per-order настройки напоминаний (правка №6; время — правка №15
        // EDIT-20): записываются как «тривиальные» поля заказа, не влияя
        // на итоги, снимки и платежи.
        if (parsed.reminderEnabled !== undefined) patch.reminderEnabled = parsed.reminderEnabled;
        if (parsed.reminderDaysBefore !== undefined) {
          patch.reminderDaysBefore = parsed.reminderDaysBefore;
        }
        if (parsed.reminderTime !== undefined) patch.reminderTime = parsed.reminderTime;

        // Итоги зависят от состава, скидки и доставки — пересчёт только тогда.
        if (itemsChanged || discountChanged || deliveryTouched) {
          patch.itemsAmount = totals.itemsAmount;
          patch.totalAmount = totals.totalAmount;
        }
        if (itemsChanged) patch.costSnapshot = costSnapshot;

        if (deliveryTouched) {
          patch.fulfillment = fulfillment;
          patch.deliveryAddressId = isDelivery ? (delivery?.addressId ?? null) : null;
          patch.deliveryAddressText = isDelivery ? (delivery?.addressText ?? null) : null;
          patch.deliveryWindowFrom = isDelivery ? (delivery?.windowFrom ?? null) : null;
          patch.deliveryWindowTo = isDelivery ? (delivery?.windowTo ?? null) : null;
          patch.deliveryCost = deliveryCost;
        }

        tx.update(orders).set(patch).where(eq(orders.id, id)).run();

        // Позиции заменяются целиком: порядок задаётся `position` по индексу.
        // Платежи, `createdAt`, `completedAt` и `notificationIds` не трогаются.
        if (itemsChanged) {
          tx.delete(orderItems).where(eq(orderItems.orderId, id)).run();
          items.forEach((item, index) => {
            tx.insert(orderItems)
              .values({
                id: deps.createId(),
                orderId: id,
                productId: item.productId ?? null,
                name: item.name,
                qty: item.qty,
                unit: item.unit,
                unitPrice: item.unitPrice,
                unitCost: item.unitCost ?? 0,
                position: index,
                createdAt: timestamp,
              })
              .run();
          });
        }
      });

      // 8. Чтение результата после commit.
      const updated = readOrderDetail(db, id);
      if (updated === null) throw notFoundError('Заказ не найден после обновления');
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
      // Per-order настройки напоминаний (правка №6) отдаются вместе с заказом:
      // агрегат Σ платежей больше не нужен — вид `no_prepayment` удалён.
      const rows = db
        .select({
          id: orders.id,
          status: orders.status,
          dueDate: orders.dueDate,
          dueTime: orders.dueTime,
          clientName: clients.name,
          reminderEnabled: orders.reminderEnabled,
          reminderDaysBefore: orders.reminderDaysBefore,
          reminderTime: orders.reminderTime,
          notificationIds: orders.notificationIds,
        })
        .from(orders)
        .innerJoin(clients, eq(orders.clientId, clients.id))
        .orderBy(asc(orders.dueDate), asc(orders.id))
        .all();

      return rows.map((row) => ({
        id: row.id,
        status: row.status,
        dueDate: row.dueDate,
        dueTime: row.dueTime,
        clientName: row.clientName,
        reminderEnabled: row.reminderEnabled,
        reminderDaysBefore: row.reminderDaysBefore,
        reminderTime: row.reminderTime,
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

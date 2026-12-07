/**
 * Репозиторий платежей: добавление частичной оплаты и возврат карточки.
 *
 * Контракт из §2 `plans/STAGE-2-ORDERS.md`:
 *
 * - [`payments.add(orderId, input): Promise<AddPaymentResult>`](payments.ts)
 *
 * Флаг предоплаты форма доплаты не передаёт: каждая доплата — отдельная строка
 * без признака предоплаты. Доплату можно добавить и после выдачи; к отменённому
 * заказу — нельзя, проверка внутри транзакции. Добавление платежа и чтение
 * результирующей карточки — в одной транзакции, момент изменения заказа
 * при этом обновляется.
 *
 * При переплате реальные деньги не отбрасываются: отдельная строка переплаты
 * считается доменным балансом (`overpaid`), а не второй формулой.
 */

import { eq } from 'drizzle-orm';
import { ZodError } from 'zod';

import { orders, payments } from '../schema';
import { readOrderDetail } from './shared';
import type { AddPaymentInput, OrderDetail } from './shared';
import { conflictError, notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { addPaymentSchema } from './validation';

/** Результат добавления платежа: новый платёж и актуальная карточка заказа. */
export interface AddPaymentResult {
    payment: {
        id: string;
        orderId: string;
        amount: number;
        paidAt: string;
        method: AddPaymentInput['method'];
        isPrepayment: boolean;
        note: string | null;
        createdAt: string;
    };
    order: OrderDetail;
}

/** Публичный контракт репозитория платежей. */
export interface PaymentsRepository {
    add(orderId: string, input: AddPaymentInput): Promise<AddPaymentResult>;
}

/**
 * Создаёт репозиторий платежей.
 *
 * `deps.createId` и `deps.now` внедряются ради управляемости в тестах.
 */
export function createPaymentsRepository(
    db: SqlExecutor,
    deps: RepositoryDeps,
): PaymentsRepository {
    return {
        async add(orderId, input) {
            let parsed;
            try {
                // Положительная сумма, момент получения, способ, необязательная заметка.
                parsed = addPaymentSchema.parse(input);
            } catch (error) {
                if (error instanceof ZodError) {
                    throw validationError('Некорректные данные платежа', error.issues);
                }
                throw error;
            }

            const paymentId = deps.createId();
            const timestamp = deps.now();

            // Запись платежа, проверка состояния заказа и чтение результирующей
            // карточки — в одной транзакции: карточка не ждёт второго чтения,
            // а статус не может измениться между записью и ответом.
            return db.transaction((tx) => {
                const order = tx
                    .select({ id: orders.id, status: orders.status })
                    .from(orders)
                    .where(eq(orders.id, orderId))
                    .get();

                if (order === undefined) throw notFoundError('Заказ не найден');
                if (order.status === 'cancelled') {
                    throw conflictError('К отменённому заказу платеж добавить нельзя');
                }

                tx.insert(payments)
                    .values({
                        id: paymentId,
                        orderId,
                        amount: parsed.amount,
                        paidAt: parsed.paidAt,
                        method: parsed.method,
                        // Доплата не является предоплатой: признак не принимается от формы.
                        isPrepayment: false,
                        note: parsed.note ?? null,
                        createdAt: timestamp,
                    })
                    .run();

                // Момент изменения заказа обновляется при добавлении платежа.
                tx.update(orders).set({ updatedAt: timestamp }).where(eq(orders.id, orderId)).run();

                const detail = readOrderDetail(tx, orderId);
                if (detail === null) throw notFoundError('Заказ не найден после добавления платежа');

                const stored = detail.payments.find((payment) => payment.id === paymentId);
                if (stored === undefined) throw notFoundError('Платёж не найден после добавления');

                return { payment: { ...stored, orderId }, order: detail };
            });
        },
    };
}


/**
 * Интеграционные тесты репозитория платежей.
 *
 * Ключевые свойства (§2 этапа 2):
 *
 * - каждая доплата — отдельная строка без признака предоплаты;
 * - добавление платежа и чтение результирующей карточки — в одной транзакции,
 *   момент изменения заказа обновляется;
 * - к отменённому заказу платеж добавить нельзя;
 * - нулевая и отрицательная сумма отклоняются;
 * - переплата не отбрасывается: `calculateOrderBalance` показывает её отдельно.
 */

import { createTestContext, insertClient } from './support/node-sqlite';
import { calculateOrderBalance } from '@/domain/balance';

/** Готовит заказ с одним платежом-предоплатой. */
async function setupOrder(prepay = 100_000) {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });

    const order = await ctx.orders.create({
        clientId,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
        prepayment:
            prepay > 0
                ? { amount: prepay, paidAt: '2026-12-01T09:00:00.000Z', method: 'cash' }
                : null,
    });

    return { ctx, orderId: order.id };
}

describe('добавление частичной оплаты', () => {
    it('сохраняет платёж и возвращает актуальную карточку', async () => {
        const { ctx, orderId } = await setupOrder();
        ctx.setNow('2026-12-06T12:00:00.000Z');

        const result = await ctx.payments.add(orderId, {
            amount: 50_000,
            paidAt: '2026-12-06T11:00:00.000Z',
            method: 'card',
            note: 'Доплата',
        });

        expect(result.payment.orderId).toBe(orderId);
        expect(result.payment.amount).toBe(50_000);
        expect(result.payment.isPrepayment).toBe(false);
        expect(result.payment.method).toBe('card');
        expect(result.order.payments).toHaveLength(2);
        // Момент изменения заказа обновился моментом записи.
        expect(result.order.updatedAt).toBe('2026-12-06T12:00:00.000Z');

        ctx.close();
    });

    it('не меняет статус заказа при частичной оплате', async () => {
        const { ctx, orderId } = await setupOrder();

        const result = await ctx.payments.add(orderId, {
            amount: 50_000,
            paidAt: '2026-12-06T11:00:00.000Z',
            method: 'cash',
        });

        expect(result.order.status).toBe('new');

        ctx.close();
    });

    it('показывает переплату отдельной строкой, не отбрасывая деньги', async () => {
        const { ctx, orderId } = await setupOrder(250_000);

        await ctx.payments.add(orderId, {
            amount: 100_000,
            paidAt: '2026-12-06T11:00:00.000Z',
            method: 'cash',
        });

        const order = await ctx.orders.getById(orderId);
        expect(order).not.toBeNull();

        const balance = calculateOrderBalance(
            {
                totalAmount: order?.totalAmount ?? 0,
                dueDate: order?.dueDate ?? '',
                payments: order?.payments ?? [],
            },
            '2026-12-05',
        );

        expect(balance.paid).toBe(350_000);
        expect(balance.total).toBe(300_000);
        expect(balance.due).toBe(0);
        expect(balance.isOverpaid).toBe(true);
        expect(balance.overpaid).toBe(50_000);

        ctx.close();
    });

    it('принимает оплату после выдачи', async () => {
        const { ctx, orderId } = await setupOrder(0);

        for (const [to, expected] of [
            ['confirmed', 'new'],
            ['in_progress', 'confirmed'],
            ['ready', 'in_progress'],
        ] as const) {
            await ctx.orders.changeStatus(orderId, { to, expectedStatus: expected });
        }
        await ctx.orders.changeStatus(orderId, {
            to: 'delivered',
            expectedStatus: 'ready',
            acknowledgedBalance: { paid: 0, due: 300_000 },
        });

        const result = await ctx.payments.add(orderId, {
            amount: 300_000,
            paidAt: '2026-12-06T11:00:00.000Z',
            method: 'cash',
        });

        expect(result.order.status).toBe('delivered');
        expect(result.order.payments).toHaveLength(1);

        ctx.close();
    });

    it('запрещает платёж к отменённому заказу', async () => {
        const { ctx, orderId } = await setupOrder(0);

        await ctx.orders.changeStatus(orderId, { to: 'cancelled', expectedStatus: 'new' });

        await expect(
            ctx.payments.add(orderId, {
                amount: 100_000,
                paidAt: '2026-12-06T11:00:00.000Z',
                method: 'cash',
            }),
        ).rejects.toMatchObject({ code: 'conflict' });

        ctx.close();
    });

    it('запрещает платёж к несуществующему заказу', async () => {
        const { ctx } = await setupOrder(0);

        await expect(
            ctx.payments.add('nope', {
                amount: 100_000,
                paidAt: '2026-12-06T11:00:00.000Z',
                method: 'cash',
            }),
        ).rejects.toMatchObject({ code: 'not_found' });

        ctx.close();
    });

    it('отклоняет нулевую и отрицательную сумму', async () => {
        const { ctx, orderId } = await setupOrder(0);

        await expect(
            ctx.payments.add(orderId, {
                amount: 0,
                paidAt: '2026-12-06T11:00:00.000Z',
                method: 'cash',
            }),
        ).rejects.toMatchObject({ code: 'validation' });

        await expect(
            ctx.payments.add(orderId, {
                amount: -100,
                paidAt: '2026-12-06T11:00:00.000Z',
                method: 'cash',
            }),
        ).rejects.toMatchObject({ code: 'validation' });

        // Ничего не записалось.
        const count = ctx.raw.prepare('SELECT COUNT(*) AS count FROM payments').get() as {
            count: number;
        };
        expect(count.count).toBe(0);

        ctx.close();
    });

    it('сохраняет несколько частичных платежей отдельными строками', async () => {
        const { ctx, orderId } = await setupOrder(0);

        await ctx.payments.add(orderId, {
            amount: 100_000,
            paidAt: '2026-12-02T09:00:00.000Z',
            method: 'cash',
        });
        await ctx.payments.add(orderId, {
            amount: 150_000,
            paidAt: '2026-12-03T09:00:00.000Z',
            method: 'card',
        });

        const order = await ctx.orders.getById(orderId);
        expect(order?.payments).toHaveLength(2);
        expect(order?.payments.map((p) => p.amount).sort()).toEqual([100_000, 150_000]);

        ctx.close();
    });
});

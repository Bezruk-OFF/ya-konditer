/**
 * Тесты группировки экрана «Сегодня» (§8 D `plans/STAGE-2-ORDERS.md`).
 *
 * Проверяется чистый модуль [`groupTodayOrders`](../today.ts): секции, признак
 * просрочки по домену долга, охват суммы и согласованность после полуночи.
 * Выданные и отменённые заказы сюда не попадают вовсе — их отсекает фильтр
 * репозитория (`todayFilters`), поэтому кандидаты на входе всегда активны.
 */

import type { OrderSummary } from '@/data/repositories/shared';

import { groupTodayOrders } from '../today';

const DAY = '2026-12-05';

/** Минимальная сводка заказа: только то, что влияет на группировку и баланс. */
function order(
    id: string,
    dueDate: string,
    options: { total?: number; paid?: number } = {},
): OrderSummary {
    const total = options.total ?? 100_000;

    return {
        id,
        status: 'new',
        clientId: 'client',
        clientName: 'Клиент',
        clientArchived: false,
        dueDate,
        dueTime: null,
        fulfillment: 'pickup',
        itemsAmount: total,
        discount: 0,
        deliveryCost: 0,
        totalAmount: total,
        payments: options.paid === undefined ? [] : [{ amount: options.paid }],
    };
}

describe('«Сегодня»: группировка заказов', () => {
    it('просроченный долг попадает в секцию «Просрочено»', () => {
        const groups = groupTodayOrders([order('a', '2026-12-03')], DAY);

        expect(groups.overdue.map((row) => row.order.id)).toEqual(['a']);
        expect(groups.today).toHaveLength(0);
        expect(groups.tomorrow).toHaveLength(0);
        expect(groups.dueTotal).toBe(100_000);
    });

    it('оплаченный заказ с прошедшим сроком не попадает ни в одну секцию', () => {
        const groups = groupTodayOrders([order('a', '2026-12-03', { paid: 100_000 })], DAY);

        expect(groups.overdue).toHaveLength(0);
        expect(groups.today).toHaveLength(0);
        expect(groups.tomorrow).toHaveLength(0);
        expect(groups.dueTotal).toBe(0);
    });

    it('долг со сроком сегодня не считается просроченным', () => {
        const groups = groupTodayOrders([order('a', '2026-12-05')], DAY);

        expect(groups.today.map((row) => row.order.id)).toEqual(['a']);
        expect(groups.overdue).toHaveLength(0);
        expect(groups.today[0]?.balance.isOverdue).toBe(false);
    });

    it('заказ на завтра попадает в секцию «На завтра»', () => {
        const groups = groupTodayOrders([order('a', '2026-12-06')], DAY);

        expect(groups.tomorrow.map((row) => row.order.id)).toEqual(['a']);
        expect(groups.today).toHaveLength(0);
    });

    it('дальний срок в видимые секции не попадает', () => {
        const groups = groupTodayOrders([order('a', '2026-12-10')], DAY);

        expect(groups.overdue).toHaveLength(0);
        expect(groups.today).toHaveLength(0);
        expect(groups.tomorrow).toHaveLength(0);
        expect(groups.dueTotal).toBe(0);
    });

    it('сумма «К оплате» охватывает только три видимые секции', () => {
        const rows = [
            order('overdue', '2026-12-03', { total: 100_000, paid: 40_000 }), // остаток 60 000
            order('today', '2026-12-05', { total: 200_000, paid: 0 }), // остаток 200 000
            order('tomorrow', '2026-12-06', { total: 50_000, paid: 50_000 }), // оплачен
            order('far', '2026-12-20', { total: 999_000, paid: 0 }), // не виден
        ];

        const groups = groupTodayOrders(rows, DAY);

        expect(groups.overdue.map((row) => row.order.id)).toEqual(['overdue']);
        expect(groups.today.map((row) => row.order.id)).toEqual(['today']);
        expect(groups.tomorrow.map((row) => row.order.id)).toEqual(['tomorrow']);
        expect(groups.dueTotal).toBe(260_000);
    });

    it('после полуночи секции и сумма меняются согласованно', () => {
        const rows = [order('a', '2026-12-06', { total: 100_000, paid: 0 })];

        expect(groupTodayOrders(rows, '2026-12-05').tomorrow.map((r) => r.order.id)).toEqual(['a']);
        expect(groupTodayOrders(rows, '2026-12-05').dueTotal).toBe(100_000);

        expect(groupTodayOrders(rows, '2026-12-06').today.map((r) => r.order.id)).toEqual(['a']);
        expect(groupTodayOrders(rows, '2026-12-06').overdue).toHaveLength(0);

        expect(groupTodayOrders(rows, '2026-12-07').overdue.map((r) => r.order.id)).toEqual(['a']);
        expect(groupTodayOrders(rows, '2026-12-07').dueTotal).toBe(100_000);
    });
});

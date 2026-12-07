/**
 * Группировка заказов экрана «Сегодня».
 *
 * Модуль реализует §5 `plans/STAGE-2-ORDERS.md`: репозиторий выбирает активные
 * статусы со сроком до завтра включительно, а фича выделяет **просроченный
 * долг** по доменному признаку и отдельно сроки «сегодня»/«завтра».
 *
 * Ключевые правила, отражённые здесь:
 *
 * - секция «Просрочено» следует домену долга (`OrderBalance.isOverdue`):
 *   это активный заказ с остатком и прошедшим сроком. Оплаченный заказ
 *   с прошедшим сроком в секцию не попадает — он остаётся в «Заказах»;
 * - сумма подписана «К оплате по этим заказам» и охватывает **только три
 *   видимые секции**, поэтому дальние и уже оплаченные истёкшие заказы
 *   в неё не входят;
 * - деньги считаются один раз доменной функцией `calculateOrderBalance`
 *   и сводятся `summarizeBalances` — второй формулы остатка нет.
 *
 * Модуль чистый: ни React, ни базы данных, поэтому проверяется юнит-тестами.
 */

import { calculateOrderBalance, summarizeBalances } from '@/domain/balance';
import type { OrderBalance } from '@/domain/balance';
import type { Kopecks } from '@/domain/money';
import { addDaysToDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import type { OrderSummary } from '@/data/repositories/shared';

/** Строка секции «Сегодня»: сводка заказа и её готовый доменный баланс. */
export interface TodayRow {
    order: OrderSummary;
    balance: OrderBalance;
}

/** Три секции экрана «Сегодня» и сумма к оплате по ним. */
export interface TodayGrouping {
    /** Просроченный долг: активный заказ с остатком и прошедшим сроком. */
    overdue: TodayRow[];
    /** Срок — сегодня. */
    today: TodayRow[];
    /** Срок — завтра. */
    tomorrow: TodayRow[];
    /** «К оплате по этим заказам»: остаток только трёх видимых секций. */
    dueTotal: Kopecks;
}

/**
 * Разбивает кандидатов «Сегодня» на три секции.
 *
 * На вход приходят заказы, уже отфильтрованные репозиторием: активные статусы
 * со сроком до завтра включительно, в хронологическом порядке. Поэтому порядок
 * строк внутри секций сохраняется естественно, а выданные и отменённые заказы
 * сюда не попадают вовсе.
 */
export function groupTodayOrders(rows: readonly OrderSummary[], day: DateOnly): TodayGrouping {
    const tomorrow = addDaysToDateOnly(day, 1);

    const overdue: TodayRow[] = [];
    const todayRows: TodayRow[] = [];
    const tomorrowRows: TodayRow[] = [];
    const visibleBalances: OrderBalance[] = [];

    for (const order of rows) {
        const balance = calculateOrderBalance(order, day);

        if (balance.isOverdue) {
            overdue.push({ order, balance });
        } else if (order.dueDate === day) {
            todayRows.push({ order, balance });
        } else if (order.dueDate === tomorrow) {
            tomorrowRows.push({ order, balance });
        } else {
            // Оплаченный заказ с прошедшим сроком и дальние сроки в видимые
            // секции не входят: первый виден в «Заказах», второй — в календаре.
            continue;
        }

        visibleBalances.push(balance);
    }

    return {
        overdue,
        today: todayRows,
        tomorrow: tomorrowRows,
        dueTotal: summarizeBalances(visibleBalances).due,
    };
}

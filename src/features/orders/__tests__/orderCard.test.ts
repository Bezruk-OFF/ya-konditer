/**
 * Тесты чистой логики карточки заказа (§8 F `plans/STAGE-2-ORDERS.md`).
 *
 * Проверяются доступные статусные действия, разметка денег, превью доплаты,
 * разбор суммы и чтение предупреждения `needs_acknowledgement`. Формулы
 * остатка не дублируются: используется доменный `calculateOrderBalance`.
 */

import { calculateOrderBalance } from '@/domain/balance';
import type { BalanceOrder } from '@/domain/balance';
import { RepositoryError } from '@/data/repositories/types';

import {
    defaultPaymentAmount,
    orderActionLabel,
    orderBalanceLines,
    orderCardActions,
    orderMutationErrorMessage,
    orderStatusLabel,
    parsePaymentAmount,
    previewPaymentBalance,
    readAcknowledgement,
} from '../orderCard';

const TODAY = '2026-12-05';

/** Вход баланса с настраиваемой суммой и платежами. */
function balanceOrder(total: number, paid: number): BalanceOrder {
    return {
        totalAmount: total,
        dueDate: TODAY,
        payments: paid > 0 ? [{ amount: paid }] : [],
    };
}

describe('действия карточки по статусу', () => {
    it('из «В работе» основное действие — выдача напрямую', () => {
        // Простой режим: шага «Готов» нет, работа выдаётся сразу.
        expect(orderCardActions('in_progress', true).primary).toBe('delivered');
    });

    it('сохранённые new/confirmed/ready обслуживаются без потери шага', () => {
        expect(orderCardActions('new', true).primary).toBe('confirmed');
        expect(orderCardActions('confirmed', true).primary).toBe('in_progress');
        expect(orderCardActions('ready', true).primary).toBe('delivered');
    });

    it('терминальные статусы не предлагают переходов', () => {
        expect(orderCardActions('delivered', true).primary).toBeNull();
        expect(orderCardActions('cancelled', true).primary).toBeNull();
        expect(orderCardActions('delivered', true).canCancel).toBe(false);
        expect(orderCardActions('cancelled', true).canCancel).toBe(false);
    });

    it('отмена доступна из активных статусов', () => {
        expect(orderCardActions('in_progress', true).canCancel).toBe(true);
        expect(orderCardActions('new', true).canCancel).toBe(true);
        expect(orderCardActions('confirmed', true).canCancel).toBe(true);
        expect(orderCardActions('ready', true).canCancel).toBe(true);
    });

    it('добавить оплату можно, когда заказ не отменён и баланс готов', () => {
        expect(orderCardActions('in_progress', true).canAddPayment).toBe(true);
        expect(orderCardActions('delivered', true).canAddPayment).toBe(true);
        expect(orderCardActions('cancelled', true).canAddPayment).toBe(false);
        // Данные не готовы — платёж не предлагаем.
        expect(orderCardActions('in_progress', false).canAddPayment).toBe(false);
    });

    it('подписи действий заданы для всех целевых статусов', () => {
        expect(orderActionLabel('confirmed')).toBe('Подтвердить');
        expect(orderActionLabel('delivered')).toBe('Выдать');
        expect(orderActionLabel('cancelled')).toBe('Отменить заказ');
    });
});

describe('подпись статуса в простом режиме', () => {
    it('показывает сохранённые new/confirmed/ready как «В работе»', () => {
        expect(orderStatusLabel('new')).toBe('В работе');
        expect(orderStatusLabel('confirmed')).toBe('В работе');
        expect(orderStatusLabel('ready')).toBe('В работе');
        expect(orderStatusLabel('in_progress')).toBe('В работе');
    });

    it('терминальные статусы не подменяет', () => {
        expect(orderStatusLabel('delivered')).toBe('Выдан');
        expect(orderStatusLabel('cancelled')).toBe('Отменён');
    });
});

describe('разметка денег', () => {
    it('при долге добавляет строку остатка', () => {
        const balance = calculateOrderBalance(balanceOrder(100_000, 40_000), TODAY);
        const lines = orderBalanceLines(balance);

        expect(lines.map((line) => line.label)).toEqual(['Итого', 'Оплачено', 'Остаток к оплате']);
        expect(lines[2]?.value).toBe(60_000);
        expect(lines[2]?.tone).toBe('danger');
    });

    it('при переплате показывает её отдельной строкой', () => {
        const balance = calculateOrderBalance(balanceOrder(100_000, 120_000), TODAY);
        const lines = orderBalanceLines(balance);

        expect(lines.map((line) => line.label)).toEqual(['Итого', 'Оплачено', 'Переплата']);
        expect(lines[2]?.value).toBe(20_000);
    });

    it('при полной оплате остатка и переплаты нет', () => {
        const balance = calculateOrderBalance(balanceOrder(100_000, 100_000), TODAY);
        const lines = orderBalanceLines(balance);

        expect(lines.map((line) => line.label)).toEqual(['Итого', 'Оплачено']);
        expect(lines[1]?.tone).toBe('success');
    });
});

describe('превью и сумма доплаты', () => {
    it('превью совпадает с доменным балансом после добавления платежа', () => {
        const order = balanceOrder(100_000, 40_000);
        const preview = previewPaymentBalance(order, 30_000, TODAY);

        expect(preview.due).toBe(30_000);
        expect(preview.paid).toBe(70_000);
        expect(preview).toEqual(
            calculateOrderBalance(
                { ...order, payments: [...order.payments, { amount: 30_000 }] },
                TODAY,
            ),
        );
    });

    it('превью показывает переплату', () => {
        const preview = previewPaymentBalance(balanceOrder(100_000, 90_000), 20_000, TODAY);
        expect(preview.due).toBe(0);
        expect(preview.overpaid).toBe(10_000);
    });

    it('сумма по умолчанию — положительный остаток, иначе пусто', () => {
        expect(defaultPaymentAmount(calculateOrderBalance(balanceOrder(100_000, 40_000), TODAY))).toBe(
            '600',
        );
        expect(defaultPaymentAmount(calculateOrderBalance(balanceOrder(100_000, 100_000), TODAY))).toBe(
            '',
        );
    });

    it('разбирает сумму и отклоняет ноль, минус и мусор', () => {
        expect(parsePaymentAmount('1 250,50')).toEqual({ amount: 125_050, error: null });
        expect(parsePaymentAmount('0').error).toBe('Сумма должна быть больше нуля');
        expect(parsePaymentAmount('-5').error).toBe('Сумма должна быть больше нуля');
        expect(parsePaymentAmount('abc').error).toBe('Введите сумму числом');
    });
});

describe('предупреждение о переходе', () => {
    it('читает предупреждение из ошибки needs_acknowledgement', () => {
        const error = new RepositoryError('needs_acknowledgement', 'Требуется подтверждение', {
            to: 'delivered',
            warning: 'Заказ не оплачен полностью: остаток 600 ₽.',
            balance: { paid: 40_000, due: 60_000 },
        });

        expect(readAcknowledgement(error)).toEqual({
            to: 'delivered',
            warning: 'Заказ не оплачен полностью: остаток 600 ₽.',
            balance: { paid: 40_000, due: 60_000 },
        });
    });

    it('игнорирует другие ошибки и повреждённые детали', () => {
        expect(readAcknowledgement(new RepositoryError('conflict', 'нет'))).toBeNull();
        expect(readAcknowledgement(new Error('нет'))).toBeNull();

        const broken = new RepositoryError('needs_acknowledgement', 'x', { to: 'delivered' });
        expect(readAcknowledgement(broken)).toBeNull();
    });
});

describe('текст ошибки записи', () => {
    it('при конфликте обещает перечитывание, а не повтор', () => {
        expect(orderMutationErrorMessage(new RepositoryError('conflict', 'x'))).toContain(
            'перечитаны',
        );
    });

    it('при сбое хранилища просит повтор вручную', () => {
        expect(orderMutationErrorMessage(new RepositoryError('storage', 'x'))).toContain('вручную');
    });
});

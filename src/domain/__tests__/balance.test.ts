/**
 * Тесты расчёта баланса заказа.
 *
 * Баланс читают карточка заказа, экран «Сегодня», список заказов, финансовая
 * сводка и расчёт налога. Ошибка здесь стоит дороже, чем в любом другом
 * месте: кондитер, увидевший неверный остаток, перестаёт доверять всем
 * цифрам приложения и возвращается в тетрадь.
 *
 * Дата «сегодня» передаётся в функцию параметром, поэтому тесты просрочки
 * не зависят от календаря: иначе они проходили бы сегодня и падали завтра.
 */

import { calculateOrderBalance, summarizeBalances } from '@/domain/balance';
import type { BalanceOrder, BalancePayment } from '@/domain/balance';

/** Фиксированная «сегодня» для всех проверок просрочки. */
const TODAY = '2026-12-05';

/** Платёж с суммой в копейках. */
function payment(amount: number): BalancePayment {
  return { amount };
}

/** Заказ на 10 000 ₽ со сроком 20 декабря 2026. */
function order(payments: BalancePayment[] = [], totalAmount = 1_000_000): BalanceOrder {
  return { totalAmount, dueDate: '2026-12-20', payments };
}

describe('суммы', () => {
  it('заказ без платежей к оплате полностью', () => {
    const balance = calculateOrderBalance(order(), TODAY);

    expect(balance.total).toBe(1_000_000);
    expect(balance.paid).toBe(0);
    expect(balance.due).toBe(1_000_000);
    expect(balance.isPaid).toBe(false);
  });

  it('предоплата уменьшает остаток', () => {
    const balance = calculateOrderBalance(order([payment(300_000)]), TODAY);

    expect(balance.paid).toBe(300_000);
    expect(balance.due).toBe(700_000);
    expect(balance.isPaid).toBe(false);
  });

  it('несколько платежей суммируются', () => {
    // История частичных доплат — причина, по которой предоплата хранится
    // списком платежей, а не полем заказа.
    const balance = calculateOrderBalance(
      order([payment(300_000), payment(400_000), payment(300_000)]),
      TODAY,
    );

    expect(balance.paid).toBe(1_000_000);
    expect(balance.due).toBe(0);
    expect(balance.isPaid).toBe(true);
  });

  it('полная оплата одним платежом закрывает заказ', () => {
    const balance = calculateOrderBalance(order([payment(1_000_000)]), TODAY);

    expect(balance.isPaid).toBe(true);
    expect(balance.isOverpaid).toBe(false);
  });

  it('переплата считается отдельно, а не отрицательным остатком', () => {
    // Отрицательный остаток ломает сортировку списков и проверки `due > 0`.
    const balance = calculateOrderBalance(order([payment(1_200_000)]), TODAY);

    expect(balance.due).toBe(0);
    expect(balance.overpaid).toBe(200_000);
    expect(balance.isOverpaid).toBe(true);
    expect(balance.isPaid).toBe(true);
  });

  it('заказ на ноль рублей считается оплаченным', () => {
    // Подарок или полностью скидочный заказ: требовать оплату не с чего.
    const balance = calculateOrderBalance(order([], 0), TODAY);

    expect(balance.total).toBe(0);
    expect(balance.due).toBe(0);
    expect(balance.isPaid).toBe(true);
    expect(balance.paidPercent).toBe(100);
  });

  it('отрицательная сумма заказа приводится к нулю', () => {
    // Такого быть не должно, но и показывать минус в «к оплате» нельзя.
    const balance = calculateOrderBalance(order([], -500_000), TODAY);

    expect(balance.total).toBe(0);
    expect(balance.due).toBe(0);
  });
});

describe('процент оплаты', () => {
  it('ноль при отсутствии платежей', () => {
    expect(calculateOrderBalance(order(), TODAY).paidPercent).toBe(0);
  });

  it('округляется до целого', () => {
    // 333 333 из 1 000 000 — это 33,3 %.
    expect(calculateOrderBalance(order([payment(333_333)]), TODAY).paidPercent).toBe(33);
  });

  it('не превышает ста процентов при переплате', () => {
    // Прогресс-бар не должен вылезать за границы; переплата показывается строкой.
    expect(calculateOrderBalance(order([payment(2_000_000)]), TODAY).paidPercent).toBe(100);
  });

  it('сто процентов при полной оплате', () => {
    expect(calculateOrderBalance(order([payment(1_000_000)]), TODAY).paidPercent).toBe(100);
  });
});

describe('просрочка', () => {
  it('срок в будущем — не просрочено', () => {
    const balance = calculateOrderBalance({ ...order(), dueDate: '2026-12-20' }, TODAY);

    expect(balance.isOverdue).toBe(false);
    expect(balance.daysUntilDue).toBe(15);
  });

  it('срок сегодня и есть долг — ещё не просрочено', () => {
    // День выдачи ещё не закончился: считать заказ просроченным утром
    // значило бы каждый день показывать ложную тревогу.
    const balance = calculateOrderBalance({ ...order(), dueDate: TODAY }, TODAY);

    expect(balance.isOverdue).toBe(false);
    expect(balance.daysUntilDue).toBe(0);
  });

  it('срок вчера и есть долг — просрочено', () => {
    const balance = calculateOrderBalance({ ...order(), dueDate: '2026-12-04' }, TODAY);

    expect(balance.isOverdue).toBe(true);
    expect(balance.daysUntilDue).toBe(-1);
  });

  it('считает дни просрочки', () => {
    const balance = calculateOrderBalance({ ...order(), dueDate: '2026-11-25' }, TODAY);

    expect(balance.daysUntilDue).toBe(-10);
    expect(balance.isOverdue).toBe(true);
  });

  it('просроченный, но оплаченный заказ не попадает в долги', () => {
    // Долга нет — значит и требовать нечего, даже если срок прошёл.
    const balance = calculateOrderBalance(
      { ...order([payment(1_000_000)]), dueDate: '2026-12-01' },
      TODAY,
    );

    expect(balance.due).toBe(0);
    expect(balance.isOverdue).toBe(false);
    expect(balance.daysUntilDue).toBe(-4);
  });
});

describe('устойчивость к повреждённым данным', () => {
  it('игнорирует некорректные суммы платежей', () => {
    // Суммы приходят из базы: NaN или дробное значение означают ошибку,
    // но баланс должен остаться числом, а не превратиться в NaN.
    const balance = calculateOrderBalance(
      order([payment(300_000), { amount: Number.NaN }, { amount: 100.5 }]),
      TODAY,
    );

    expect(balance.paid).toBe(300_000);
    expect(Number.isInteger(balance.due)).toBe(true);
  });

  it('некорректная дата срока не создаёт просрочку', () => {
    // Ошибка в данных не должна превращаться в требование денег.
    const balance = calculateOrderBalance({ ...order(), dueDate: 'не дата' }, TODAY);

    expect(balance.daysUntilDue).toBe(0);
    expect(balance.isOverdue).toBe(false);
  });

  it('некорректная дата «сегодня» не создаёт просрочку', () => {
    const balance = calculateOrderBalance(order(), 'мусор');

    expect(balance.isOverdue).toBe(false);
  });
});

describe('сводка по заказам', () => {
  it('суммирует выручку, полученное и остаток', () => {
    const summary = summarizeBalances([
      calculateOrderBalance(order([payment(1_000_000)]), TODAY),
      calculateOrderBalance(order([payment(300_000)]), TODAY),
      calculateOrderBalance(order(), TODAY),
    ]);

    expect(summary.total).toBe(3_000_000);
    expect(summary.paid).toBe(1_300_000);
    expect(summary.due).toBe(1_700_000);
  });

  it('отдельно считает просроченный остаток', () => {
    // Это деньги, которые пора требовать: отдельная строка в сводке
    // важнее их присутствия в общем остатке.
    const summary = summarizeBalances([
      calculateOrderBalance({ ...order([payment(300_000)]), dueDate: '2026-11-01' }, TODAY),
      calculateOrderBalance({ ...order(), dueDate: '2026-12-20' }, TODAY),
    ]);

    expect(summary.due).toBe(1_700_000);
    expect(summary.overdue).toBe(700_000);
    expect(summary.overdueCount).toBe(1);
  });

  it('считает оплаченные, неоплаченные и просроченные заказы', () => {
    const summary = summarizeBalances([
      calculateOrderBalance(order([payment(1_000_000)]), TODAY),
      calculateOrderBalance({ ...order(), dueDate: '2026-11-01' }, TODAY),
      calculateOrderBalance(order(), TODAY),
    ]);

    expect(summary.paidCount).toBe(1);
    expect(summary.unpaidCount).toBe(2);
    expect(summary.overdueCount).toBe(1);
  });

  it('пустой список даёт нули, а не ошибку', () => {
    expect(summarizeBalances([])).toEqual({
      total: 0,
      paid: 0,
      due: 0,
      overdue: 0,
      unpaidCount: 0,
      overdueCount: 0,
      paidCount: 0,
    });
  });

  it('переплата не уменьшает общий остаток к оплате', () => {
    // Иначе переплата по одному заказу скрыла бы долг по другому,
    // и кондитер не увидел бы, что с ним ещё не рассчитались.
    const summary = summarizeBalances([
      calculateOrderBalance(order([payment(1_500_000)]), TODAY),
      calculateOrderBalance(order(), TODAY),
    ]);

    expect(summary.due).toBe(1_000_000);
    expect(summary.paid).toBe(1_500_000);
  });
});

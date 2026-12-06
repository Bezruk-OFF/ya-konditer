/**
 * Тесты налога НПД и чистой прибыли.
 *
 * Это единственная цифра в приложении с последствиями за пределами экрана:
 * по ней кондитер платит в ФНС. Поэтому проверяются не только ставки, но
 * и границы: нулевая выручка, убыток, режим «без налога», изменение ставок.
 *
 * Модуль считает налог по **полученным деньгам**, а не по сумме заказов, —
 * это принципиально при частичных предоплатах, и здесь есть тест именно на это.
 */

import { CUSTOMER_TYPES } from '@/data/schema';
import {
  DEFAULT_TAX_RATES,
  DEFAULT_TAX_SETTINGS,
  TAX_DISCLAIMER,
  calculateNetProfit,
  calculateTax,
  calculateTaxBase,
} from '@/domain/tax';
import type { TaxableIncome, TaxCustomerType } from '@/domain/tax';

/** Поступление от физлица. */
function fromIndividual(amount: number): TaxableIncome {
  return { amount, customerType: 'individual' };
}

/** Поступление от юрлица. */
function fromLegal(amount: number): TaxableIncome {
  return { amount, customerType: 'legal' };
}

/** Настройки НПД с действующими ставками. */
const NPD = { mode: 'npd', rates: DEFAULT_TAX_RATES } as const;

describe('ставки по умолчанию', () => {
  it('4 % с физлиц и 6 % с юрлиц', () => {
    expect(DEFAULT_TAX_RATES).toEqual({ individualPercent: 4, legalPercent: 6 });
  });

  it('по умолчанию налог не считается', () => {
    // Пока пользователь не включил режим, приложение не должно показывать
    // налог: он может работать по другому режиму или не быть самозанятым.
    expect(DEFAULT_TAX_SETTINGS.mode).toBe('none');
  });
});

describe('налоговая база', () => {
  it('разделяет поступления по типу клиента', () => {
    const base = calculateTaxBase([fromIndividual(300_000), fromLegal(500_000)]);

    expect(base.individual).toBe(300_000);
    expect(base.legal).toBe(500_000);
    expect(base.total).toBe(800_000);
  });

  it('суммирует несколько поступлений одного типа', () => {
    const base = calculateTaxBase([
      fromIndividual(100_000),
      fromIndividual(250_000),
      fromLegal(1_000_000),
    ]);

    expect(base.individual).toBe(350_000);
    expect(base.legal).toBe(1_000_000);
    expect(base.total).toBe(1_350_000);
  });

  it('пустой список даёт нули', () => {
    expect(calculateTaxBase([])).toEqual({ individual: 0, legal: 0, total: 0 });
  });

  it('игнорирует повреждённые суммы', () => {
    // Налог, посчитанный по мусорному значению, хуже отсутствия налога:
    // он выглядит правдоподобно, и его невозможно объяснить.
    const base = calculateTaxBase([
      fromIndividual(100_000),
      { amount: Number.NaN, customerType: 'individual' },
      { amount: 50.5, customerType: 'legal' },
    ]);

    expect(base.individual).toBe(100_000);
    expect(base.legal).toBe(0);
    expect(Number.isInteger(base.total)).toBe(true);
  });
});

describe('расчёт налога по ставкам', () => {
  it('считает 4 % с физлиц', () => {
    const result = calculateTax([fromIndividual(1_000_000)], NPD);

    expect(result.individualTax).toBe(40_000);
    expect(result.legalTax).toBe(0);
    expect(result.tax).toBe(40_000);
  });

  it('считает 6 % с юрлиц', () => {
    const result = calculateTax([fromLegal(1_000_000)], NPD);

    expect(result.legalTax).toBe(60_000);
    expect(result.individualTax).toBe(0);
    expect(result.tax).toBe(60_000);
  });

  it('складывает налог с обеих баз', () => {
    // Кондитер обычно работает и с частными заказчиками, и с организациями.
    const result = calculateTax([fromIndividual(1_000_000), fromLegal(1_000_000)], NPD);

    expect(result.individualTax).toBe(40_000);
    expect(result.legalTax).toBe(60_000);
    expect(result.tax).toBe(100_000);
  });

  it('округляет до копейки', () => {
    // 4 % от 333 333 копеек — 13 333,32 копейки.
    const result = calculateTax([fromIndividual(333_333)], NPD);

    expect(result.individualTax).toBe(13_333);
    expect(Number.isInteger(result.tax)).toBe(true);
  });

  it('считает налог с полученных денег, а не с суммы заказов', () => {
    // Заказ на 10 000 ₽ с предоплатой 3 000 ₽: налог считается с 3 000.
    // Иначе кондитер заплатил бы налог с денег, которых ещё не получил.
    const result = calculateTax([fromIndividual(300_000)], NPD);

    expect(result.base.total).toBe(300_000);
    expect(result.tax).toBe(12_000);
  });

  it('нулевая выручка даёт нулевой налог', () => {
    const result = calculateTax([], NPD);

    expect(result.tax).toBe(0);
    expect(result.base.total).toBe(0);
  });
});

describe('режим без налога', () => {
  it('налог равен нулю, но база заполнена', () => {
    // База показывается как справка: полезно понимать порядок цифр,
    // даже если режим не включён.
    const result = calculateTax([fromIndividual(1_000_000)], {
      mode: 'none',
      rates: DEFAULT_TAX_RATES,
    });

    expect(result.tax).toBe(0);
    expect(result.individualTax).toBe(0);
    expect(result.legalTax).toBe(0);
    expect(result.base.total).toBe(1_000_000);
    expect(result.mode).toBe('none');
  });

  it('не показывает оговорку, когда налога нет', () => {
    // Оговорка рядом с нулём читается как шум и приучает не читать
    // предупреждения вообще.
    const result = calculateTax([fromIndividual(1_000_000)], {
      mode: 'none',
      rates: DEFAULT_TAX_RATES,
    });

    expect(result.disclaimer).toBe('');
  });
});

describe('редактируемые ставки', () => {
  it('применяет ставки из настроек', () => {
    // Ставки меняются законодательно, а приложение обновляется не мгновенно.
    const result = calculateTax([fromIndividual(1_000_000)], {
      mode: 'npd',
      rates: { individualPercent: 5, legalPercent: 7 },
    });

    expect(result.tax).toBe(50_000);
    expect(result.rates).toEqual({ individualPercent: 5, legalPercent: 7 });
  });

  it('нулевые ставки дают нулевой налог', () => {
    const result = calculateTax([fromIndividual(1_000_000)], {
      mode: 'npd',
      rates: { individualPercent: 0, legalPercent: 0 },
    });

    expect(result.tax).toBe(0);
  });

  it('возвращает применённые ставки рядом с суммой', () => {
    // Пользователь должен видеть, по какой ставке посчитана цифра.
    const result = calculateTax([fromLegal(1_000_000)], NPD);

    expect(result.rates.legalPercent).toBe(6);
  });
});

describe('оговорка о справочном расчёте', () => {
  it('присутствует, когда налог больше нуля', () => {
    // Ответственность за правильность остаётся на пользователе,
    // и он должен видеть это рядом с цифрой.
    const result = calculateTax([fromIndividual(1_000_000)], NPD);

    expect(result.disclaimer).toBe(TAX_DISCLAIMER);
  });

  it('отсутствует при нулевом налоге в режиме НПД', () => {
    const result = calculateTax([], NPD);

    expect(result.disclaimer).toBe('');
  });
});

describe('чистая прибыль', () => {
  it('вычитает себестоимость, расходы и налог', () => {
    const profit = calculateNetProfit({
      paid: 5_000_000,
      cost: 2_000_000,
      expenses: 800_000,
      tax: 200_000,
    });

    expect(profit.netProfit).toBe(2_000_000);
  });

  it('без себестоимости и расходов прибыль равна оплате минус налог', () => {
    const profit = calculateNetProfit({ paid: 1_000_000, cost: 0, expenses: 0, tax: 40_000 });

    expect(profit.netProfit).toBe(960_000);
  });

  it('возвращает убыток отрицательным числом', () => {
    // Работа в минус — реальность, и кондитер должен её видеть.
    // Приведение к нулю показывало бы благополучие там, где его нет.
    const profit = calculateNetProfit({
      paid: 1_000_000,
      cost: 1_500_000,
      expenses: 0,
      tax: 0,
    });

    expect(profit.netProfit).toBe(-500_000);
  });

  it('нулевая выручка даёт убыток, равный расходам', () => {
    const profit = calculateNetProfit({ paid: 0, cost: 0, expenses: 300_000, tax: 0 });

    expect(profit.netProfit).toBe(-300_000);
  });

  it('считает маржинальность в процентах от полученного', () => {
    const profit = calculateNetProfit({
      paid: 5_000_000,
      cost: 2_000_000,
      expenses: 800_000,
      tax: 200_000,
    });

    // 2 000 000 из 5 000 000 — это 40 %.
    expect(profit.marginPercent).toBe(40);
  });

  it('маржинальность отрицательна при убытке', () => {
    const profit = calculateNetProfit({ paid: 1_000_000, cost: 1_500_000, expenses: 0, tax: 0 });

    expect(profit.marginPercent).toBe(-50);
  });

  it('маржинальность нулевая при отсутствии выручки', () => {
    // Делить на ноль нельзя: показываем ноль, а не бесконечность.
    const profit = calculateNetProfit({ paid: 0, cost: 0, expenses: 0, tax: 0 });

    expect(profit.marginPercent).toBe(0);
  });

  it('отрицательные расходы приводятся к нулю', () => {
    // Оплата «минус пятьсот рублей» или отрицательная себестоимость —
    // это опечатка, и она не должна увеличивать прибыль.
    const profit = calculateNetProfit({
      paid: 1_000_000,
      cost: -500_000,
      expenses: -200_000,
      tax: 0,
    });

    expect(profit.cost).toBe(0);
    expect(profit.expenses).toBe(0);
    expect(profit.netProfit).toBe(1_000_000);
  });

  it('возвращает все слагаемые для расшифровки', () => {
    // «Прибыль 12 000 ₽» без расшифровки не вызывает доверия,
    // поэтому каждое слагаемое возвращается отдельно.
    const profit = calculateNetProfit({
      paid: 5_000_000,
      cost: 2_000_000,
      expenses: 800_000,
      tax: 200_000,
    });

    expect(profit).toEqual({
      paid: 5_000_000,
      cost: 2_000_000,
      expenses: 800_000,
      tax: 200_000,
      netProfit: 2_000_000,
      marginPercent: 40,
    });
  });
});

describe('согласованность типов клиента со схемой', () => {
  it('типы налога совпадают с типами клиента в базе', () => {
    // Если набор разойдётся, налог посчитается не по той ставке —
    // и заметит это налоговая, а не тест.
    const taxTypes: TaxCustomerType[] = ['individual', 'legal'];

    expect(taxTypes).toEqual([...CUSTOMER_TYPES]);
  });
});

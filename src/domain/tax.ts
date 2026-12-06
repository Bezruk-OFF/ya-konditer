/**
 * Налог на профессиональный доход (НПД) и чистая прибыль.
 *
 * Почему это отдельный модуль, а не строки в финансовой сводке. Налог —
 * единственная цифра в приложении, ошибка в которой имеет последствия за
 * пределами экрана: кондитер платит по ней в ФНС. Поэтому расчёт живёт
 * в домене, покрыт тестами на граничные случаи и не зависит от React и
 * базы данных.
 *
 * Главное ограничение, зафиксированное в `plans/PLAN.md` (раздел 11):
 * **расчёт носит информационный характер**. Ставки редактируемы, режим
 * налогообложения пользователь выбирает сам, а ответственность за
 * правильность остаётся на нём. Приложение не заменяет налоговую декларацию
 * и не должно делать вид, что заменяет.
 *
 * Формулы из плана (раздел 7):
 *
 * ```
 * tax_base_legal   = Σ оплат периода по заказам, где customer_type = legal      → × 6%
 * tax_base_indiv   = Σ оплат периода по заказам, где customer_type = individual → × 4%
 * tax              = tax_base_legal × 0.06 + tax_base_indiv × 0.04
 * net_profit       = оплачено − себестоимость − расходы − налог
 * ```
 */

import { percentOfKopecks, sumKopecks } from './money';
import type { Kopecks } from './money';

/**
 * Тип клиента, определяющий ставку.
 *
 * Дублируется здесь намеренно: домен не должен зависеть от схемы БД.
 * Согласованность значений проверяется тестом — если набор разойдётся,
 * тест упадёт, а не пользователь получит неверный налог.
 */
export type TaxCustomerType = 'individual' | 'legal';

/** Режим налогообложения. */
export type TaxMode = 'none' | 'npd';

/**
 * Ставки налога в процентах.
 *
 * Значения по умолчанию — действующие ставки НПД. Они редактируемы через
 * настройки: ставки меняются законодательно, а приложение обновляется не
 * мгновенно, да и кондитер может работать в другом режиме.
 */
export interface TaxRates {
  /** Ставка с доходов от физических лиц. */
  individualPercent: number;
  /** Ставка с доходов от юридических лиц и индивидуальных предпринимателей. */
  legalPercent: number;
}

/** Действующие ставки НПД, если пользователь не изменил их в настройках. */
export const DEFAULT_TAX_RATES: TaxRates = {
  individualPercent: 4,
  legalPercent: 6,
};

/** Настройки налогообложения, как они хранятся в `settings`. */
export interface TaxSettings {
  mode: TaxMode;
  rates: TaxRates;
}

/** Настройки по умолчанию: налог не считается, пока пользователь не включил режим. */
export const DEFAULT_TAX_SETTINGS: TaxSettings = {
  mode: 'none',
  rates: DEFAULT_TAX_RATES,
};

/**
 * Поступление денег, облагаемое налогом.
 *
 * Ключевая мысль: налогом облагается **факт получения денег**, а не сумма
 * заказа. Заказ на 10 000 ₽ с предоплатой 3 000 ₽ создаёт налоговую базу
 * 3 000 ₽, а не 10 000. Поэтому база считается по платежам, а не по заказам.
 */
export interface TaxableIncome {
  /** Сумма полученных денег, в копейках. */
  amount: Kopecks;
  /**
   * Тип клиента на момент оплаты.
   *
   * Берётся из снимка в заказе (`orders.customer_type`), а не из текущего
   * признака клиента: если клиент стал юрлицом в декабре, налог за ноябрь
   * пересчитываться не должен.
   */
  customerType: TaxCustomerType;
}

/** Разбивка налоговой базы по ставкам. */
export interface TaxBase {
  /** Получено от физлиц. */
  individual: Kopecks;
  /** Получено от юрлиц. */
  legal: Kopecks;
  /** Всего получено. */
  total: Kopecks;
}

/** Итог расчёта налога. */
export interface TaxBreakdown {
  /** База по каждой ставке. */
  base: TaxBase;
  /** Налог с доходов от физлиц. */
  individualTax: Kopecks;
  /** Налог с доходов от юрлиц. */
  legalTax: Kopecks;
  /** Итоговый налог. */
  tax: Kopecks;
  /** Ставки, применённые в расчёте: их нужно показать рядом с суммой. */
  rates: TaxRates;
  /** Режим, в котором считался налог. */
  mode: TaxMode;
  /**
   * Сообщение для интерфейса о том, что расчёт справочный.
   *
   * Всегда заполнено, когда налог больше нуля: пользователь должен видеть
   * оговорку рядом с цифрой, а не искать её в настройках.
   */
  disclaimer: string;
}

/** Текст оговорки. Один источник, чтобы формулировка не расползалась по экранам. */
export const TAX_DISCLAIMER =
  'Расчёт носит информационный характер. Сверяйте суммы в приложении ФНС «Мой налог».';

/**
 * Считает налоговую базу по списку поступлений.
 *
 * Некорректные суммы игнорируются: налог, посчитанный по мусорному значению,
 * хуже отсутствия налога — он выглядит правдоподобно.
 */
export function calculateTaxBase(income: readonly TaxableIncome[]): TaxBase {
  const individual = sumKopecks(
    income.filter((item) => item.customerType === 'individual').map((item) => item.amount),
  );
  const legal = sumKopecks(
    income.filter((item) => item.customerType === 'legal').map((item) => item.amount),
  );

  return { individual, legal, total: individual + legal };
}

/**
 * Считает налог НПД.
 *
 * В режиме `none` налог равен нулю, но база всё равно заполняется: пользователю
 * полезно видеть, сколько он заплатил бы, если бы включил режим. Это не
 * подталкивание к уплате, а справка — многие кондитеры совмещают НПД с
 * работой по трудовому договору и хотят понимать порядок цифр.
 */
export function calculateTax(
  income: readonly TaxableIncome[],
  settings: TaxSettings = DEFAULT_TAX_SETTINGS,
): TaxBreakdown {
  const base = calculateTaxBase(income);

  if (settings.mode === 'none') {
    return {
      base,
      individualTax: 0,
      legalTax: 0,
      tax: 0,
      rates: settings.rates,
      mode: settings.mode,
      disclaimer: '',
    };
  }

  const individualTax = percentOfKopecks(base.individual, settings.rates.individualPercent);
  const legalTax = percentOfKopecks(base.legal, settings.rates.legalPercent);
  const tax = individualTax + legalTax;

  return {
    base,
    individualTax,
    legalTax,
    tax,
    rates: settings.rates,
    mode: settings.mode,
    // Оговорка нужна только там, где есть цифра: рядом с нулём она читается
    // как шум и приучает не читать предупреждения вообще.
    disclaimer: tax > 0 ? TAX_DISCLAIMER : '',
  };
}

/**
 * Данные для расчёта чистой прибыли.
 *
 * Названия говорят, что именно вычитается: кондитер должен понимать,
 * из чего сложилась цифра, иначе он ей не поверит.
 */
export interface ProfitInput {
  /** Получено денег за период, в копейках. */
  paid: Kopecks;
  /** Себестоимость выполненных заказов, в копейках. */
  cost: Kopecks;
  /** Прочие расходы за период: аренда, упаковка, реклама. */
  expenses: Kopecks;
  /** Налог за период. */
  tax: Kopecks;
}

/**
 * Итог расчёта чистой прибыли.
 *
 * Отдельные поля вместо одной суммы: пользователь должен видеть, куда ушли
 * деньги. «Прибыль 12 000 ₽» без расшифровки вызывает недоверие, а
 * «получено 50 000, себестоимость 20 000, расходы 8 000, налог 2 000,
 * прибыль 20 000» — понятно и проверяемо.
 */
export interface ProfitBreakdown {
  paid: Kopecks;
  cost: Kopecks;
  expenses: Kopecks;
  tax: Kopecks;
  /** Чистая прибыль. Может быть отрицательной: работа в убыток — реальность. */
  netProfit: Kopecks;
  /** Маржинальность в процентах от полученного. Для нулевой выручки — ноль. */
  marginPercent: number;
}

/**
 * Считает чистую прибыль.
 *
 * ```
 * net_profit = оплачено − себестоимость − расходы − налог
 * ```
 *
 * Убыток возвращается отрицательным числом, а не приводится к нулю:
 * кондитер должен видеть, что месяц закрыт в минус, иначе приложение
 * покажет благополучие там, где его нет. Отрицательная прибыль — это
 * информация, а не ошибка данных.
 */
export function calculateNetProfit(input: ProfitInput): ProfitBreakdown {
  const paid = nonNegativeKopecks(input.paid);
  const cost = nonNegativeKopecks(input.cost);
  const expenses = nonNegativeKopecks(input.expenses);
  const tax = nonNegativeKopecks(input.tax);
  const netProfit = paid - cost - expenses - tax;

  return {
    paid,
    cost,
    expenses,
    tax,
    netProfit,
    marginPercent: paid > 0 ? Math.round((netProfit / paid) * 100) : 0,
  };
}

/**
 * Приводит сумму к целому неотрицательному числу копеек.
 *
 * Отрицательная себестоимость или расход — это ошибка ввода, а не экономика:
 * вернуть её в расчёт значило бы увеличить прибыль за счёт опечатки.
 * Для `paid` отрицательное значение тоже невозможно: полученных «минус
 * пятьсот рублей» не бывает.
 */
function nonNegativeKopecks(value: Kopecks): Kopecks {
  if (!Number.isFinite(value) || value < 0) return 0;

  return Math.round(value);
}

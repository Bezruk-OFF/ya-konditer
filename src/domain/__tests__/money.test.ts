import {
  formatKopecks,
  isValidKopecks,
  kopecksToRubles,
  lineTotalKopecks,
  parseAmountToKopecks,
  percentOfKopecks,
  roundKopecks,
  rublesToKopecks,
  splitKopecks,
  sumKopecks,
  unitPriceKopecks,
} from '../money';

describe('деньги: хранение в копейках целым числом', () => {
  it('считает корректными только целые конечные числа', () => {
    expect(isValidKopecks(0)).toBe(true);
    expect(isValidKopecks(125000)).toBe(true);
    expect(isValidKopecks(-5000)).toBe(true);

    expect(isValidKopecks(12.5)).toBe(false);
    expect(isValidKopecks(Number.NaN)).toBe(false);
    expect(isValidKopecks(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidKopecks('1250')).toBe(false);
    expect(isValidKopecks(null)).toBe(false);
  });

  it('округляет до копейки и защищает от мусора', () => {
    expect(roundKopecks(1250.4)).toBe(1250);
    expect(roundKopecks(1250.5)).toBe(1251);
    expect(roundKopecks(Number.NaN)).toBe(0);
    expect(roundKopecks(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('переводит рубли в копейки без потери копейки', () => {
    expect(rublesToKopecks(1250)).toBe(125000);
    expect(rublesToKopecks(0.1)).toBe(10);
    expect(rublesToKopecks(19.99)).toBe(1999);
    // Классический источник ошибок: 0.1 + 0.2 в рублях.
    expect(rublesToKopecks(0.1) + rublesToKopecks(0.2)).toBe(rublesToKopecks(0.3));
  });

  it('переводит копейки в рубли для отображения', () => {
    expect(kopecksToRubles(125000)).toBe(1250);
    expect(kopecksToRubles(1999)).toBe(19.99);
  });
});

describe('деньги: разбор суммы, введённой пользователем', () => {
  it('понимает целые суммы', () => {
    expect(parseAmountToKopecks('1250')).toBe(125000);
    expect(parseAmountToKopecks(' 900 ')).toBe(90000);
  });

  it('понимает запятую и точку как десятичный разделитель', () => {
    expect(parseAmountToKopecks('1250,50')).toBe(125050);
    expect(parseAmountToKopecks('1250.50')).toBe(125050);
    expect(parseAmountToKopecks('19,9')).toBe(1990);
  });

  it('игнорирует пробелы разрядов и символ рубля', () => {
    expect(parseAmountToKopecks('1 250')).toBe(125000);
    expect(parseAmountToKopecks('1\u00A0250 ₽')).toBe(125000);
    expect(parseAmountToKopecks('1250 руб.')).toBe(125000);
  });

  it('понимает отрицательные суммы, например скидку', () => {
    expect(parseAmountToKopecks('-500')).toBe(-50000);
  });

  it('возвращает null на том, что не является суммой', () => {
    expect(parseAmountToKopecks('')).toBeNull();
    expect(parseAmountToKopecks('   ')).toBeNull();
    expect(parseAmountToKopecks('абв')).toBeNull();
    expect(parseAmountToKopecks('.')).toBeNull();
    expect(parseAmountToKopecks('-')).toBeNull();
    expect(parseAmountToKopecks('12.34.56')).toBeNull();
    expect(parseAmountToKopecks('1e5')).toBeNull();
  });

  it('округляет третий знак после запятой, которого в деньгах не существует', () => {
    expect(parseAmountToKopecks('10,005')).toBe(1001);
    expect(parseAmountToKopecks('10,004')).toBe(1000);
  });
});

describe('деньги: формат для отображения', () => {
  it('показывает сумму с разделителями разрядов и символом рубля', () => {
    expect(formatKopecks(125000)).toBe('1\u00A0250\u00A0₽');
    expect(formatKopecks(100000000)).toBe('1\u00A0000\u00A0000\u00A0₽');
    expect(formatKopecks(0)).toBe('0\u00A0₽');
  });

  it('показывает копейки только при необходимости', () => {
    expect(formatKopecks(125050)).toBe('1\u00A0250,50\u00A0₽');
    expect(formatKopecks(90005)).toBe('900,05\u00A0₽');
  });

  it('помечает отрицательные суммы типографским минусом', () => {
    expect(formatKopecks(-50000)).toBe('−500\u00A0₽');
  });

  it('умеет форматировать без символа валюты, если он уже подписан рядом в интерфейсе', () => {
    expect(formatKopecks(125000, { withSymbol: false })).toBe('1\u00A0250');
  });

  it('не падает на некорректном значении и показывает ноль', () => {
    expect(formatKopecks(Number.NaN)).toBe('0\u00A0₽');
  });
});

describe('деньги: суммирование и скидки', () => {
  it('складывает позиции заказа', () => {
    expect(sumKopecks([125000, 90000, 30000])).toBe(245000);
    expect(sumKopecks([])).toBe(0);
  });

  it('игнорирует некорректные значения вместо того, чтобы испортить итог', () => {
    expect(sumKopecks([125000, Number.NaN, 90000])).toBe(215000);
  });

  it('считает скидку и налог процентом от суммы', () => {
    expect(percentOfKopecks(100000, 10)).toBe(10000);
    expect(percentOfKopecks(245000, 6)).toBe(14700);
    expect(percentOfKopecks(245000, 4)).toBe(9800);
    expect(percentOfKopecks(33300, 4)).toBe(1332);
  });

  it('округляет процент до копейки, не оставляя дробного хвоста', () => {
    const tax = percentOfKopecks(33333, 4);
    expect(Number.isInteger(tax)).toBe(true);
    expect(tax).toBe(1333);
  });
});

describe('деньги: позиции заказа', () => {
  it('считает сумму позиции как количество на цену', () => {
    expect(lineTotalKopecks(2, 125000)).toBe(250000);
    expect(lineTotalKopecks(1.5, 80000)).toBe(120000);
    expect(lineTotalKopecks(3, 99990)).toBe(299970);
  });

  it('возвращает ноль при некорректных входных данных', () => {
    expect(lineTotalKopecks(Number.NaN, 125000)).toBe(0);
    expect(lineTotalKopecks(2, 1250.5)).toBe(0);
  });

  it('вычисляет цену за единицу и защищает от деления на ноль', () => {
    expect(unitPriceKopecks(250000, 2)).toBe(125000);
    expect(unitPriceKopecks(120000, 1.5)).toBe(80000);
    expect(unitPriceKopecks(250000, 0)).toBe(0);
    expect(unitPriceKopecks(250000, -1)).toBe(0);
  });
});

describe('деньги: распределение суммы по позициям', () => {
  it('делит сумму пропорционально весам', () => {
    expect(splitKopecks(100000, [1, 1])).toEqual([50000, 50000]);
    expect(splitKopecks(300000, [1, 2])).toEqual([100000, 200000]);
  });

  it('гарантирует, что сумма долей точно равна исходной сумме', () => {
    // Главный риск распределения скидки: потерянная копейка в отчёте.
    const parts = splitKopecks(100, [1, 1, 1]);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(100);

    const messy = splitKopecks(1000, [3, 3, 3]);
    expect(messy.reduce((sum, part) => sum + part, 0)).toBe(1000);
  });

  it('делит поровну, если веса не заданы', () => {
    expect(splitKopecks(90000, [0, 0])).toEqual([45000, 45000]);
    expect(splitKopecks(100, [0, 0, 0])).toEqual([33, 33, 34]);
  });

  it('возвращает пустой список для пустого набора весов', () => {
    expect(splitKopecks(100000, [])).toEqual([]);
  });
});

describe('деньги: защита от некорректных входных данных', () => {
  /**
   * Суммы приходят из базы, из полей ввода и из расчётов. Некорректное
   * значение означает ошибку в другом месте, но денежный модуль обязан
   * остаться предсказуемым: NaN, попавший в итог заказа, обнуляет всю
   * финансовую картину и делает её необъяснимой.
   */
  it('перевод рублей в копейки переживает бесконечность', () => {
    expect(rublesToKopecks(Number.POSITIVE_INFINITY)).toBe(0);
    expect(rublesToKopecks(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(rublesToKopecks(Number.NaN)).toBe(0);
  });

  it('разбор суммы переживает переполнение до бесконечности', () => {
    // Строка проходит проверку формата, но число из неё не помещается
    // в double: результат должен быть null, а не Infinity в копейках.
    expect(parseAmountToKopecks('1e999')).toBeNull();
  });

  it('процент от суммы переживает некорректные аргументы', () => {
    expect(percentOfKopecks(Number.NaN, 10)).toBe(0);
    expect(percentOfKopecks(100000, Number.NaN)).toBe(0);
    expect(percentOfKopecks(100000, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('распределение суммы переживает некорректную исходную сумму', () => {
    // Дробный или нечисловой итог означает ошибку выше по стеку:
    // делить его между позициями нельзя, но и падать не нужно.
    expect(splitKopecks(Number.NaN, [1, 2])).toEqual([0, 0]);
    expect(splitKopecks(100.5, [1, 2])).toEqual([0, 0]);
  });

  it('распределение игнорирует отрицательные и мусорные веса', () => {
    // Вес — это количество или цена позиции: отрицательным, дробным мусором
    // или бесконечностью он быть не может. Такой вес считается нулевым,
    // а не «очень большим»: иначе одна испорченная позиция забрала бы
    // всю скидку на себя.
    expect(splitKopecks(1000, [-1, 1])).toEqual([0, 1000]);
    expect(splitKopecks(1000, [Number.NaN, 1])).toEqual([0, 1000]);
    expect(splitKopecks(1000, [Number.POSITIVE_INFINITY, 1])).toEqual([0, 1000]);
  });
});

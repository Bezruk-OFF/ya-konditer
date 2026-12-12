/**
 * Тесты маржи по заказам (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Проверяем не только «доход минус себестоимость», но и что ручной снимок
 * `orders.cost_snapshot` согласован с авто-расчётом по позициям: кондитер
 * не должен видеть две разные себестоимости одного заказа.
 */

import {
  itemsCostKopecks,
  marginRevenue,
  orderCostKopecks,
  orderMargin,
  summarizeMargins,
} from '@/domain/margin';
import type { MarginItem, MarginOrder } from '@/domain/margin';

/** Позиция: цена и себестоимость в копейках, количество по умолчанию — 1. */
function item(unitPrice: number, unitCost: number, qty = 1): MarginItem {
  return { qty, unitPrice, unitCost };
}

/** Заказ: снимок изделий, скидка, себестоимость и позиции. */
function order(
  itemsAmount: number,
  items: MarginItem[],
  options: { discount?: number; costSnapshot?: number } = {},
): MarginOrder {
  return {
    itemsAmount,
    discount: options.discount ?? 0,
    costSnapshot: options.costSnapshot ?? 0,
    items,
  };
}

describe('доход от изделий', () => {
  it('равен стоимости изделий минус скидка', () => {
    expect(marginRevenue({ itemsAmount: 300000, discount: 50000 })).toBe(250000);
  });

  it('не уходит в минус при скидке больше стоимости изделий', () => {
    expect(marginRevenue({ itemsAmount: 100000, discount: 150000 })).toBe(0);
  });

  it('игнорирует отрицательные входы', () => {
    expect(marginRevenue({ itemsAmount: -100, discount: -50 })).toBe(0);
  });
});

describe('авто-себестоимость по позициям', () => {
  it('суммирует себестоимость с учётом количества', () => {
    expect(itemsCostKopecks([item(100000, 40000, 2), item(50000, 10000)])).toBe(90000);
  });

  it('округляет каждую строку один раз', () => {
    // 1,5 × 33333 = 49999,5 → 50000.
    expect(itemsCostKopecks([item(100000, 33333, 1.5)])).toBe(50000);
  });

  it('возвращает ноль для пустого списка позиций', () => {
    expect(itemsCostKopecks([])).toBe(0);
  });
});

describe('принятая себестоимость', () => {
  it('берёт снимок, когда он записан', () => {
    const target = order(200000, [item(100000, 40000, 2)], { costSnapshot: 70000 });
    expect(orderCostKopecks(target)).toBe(70000);
  });

  it('считает по позициям при нулевом снимке', () => {
    const target = order(200000, [item(100000, 40000, 2)]);
    expect(orderCostKopecks(target)).toBe(80000);
  });
});

describe('маржа по заказу', () => {
  it('базовая: доход минус себестоимость из позиций', () => {
    const result = orderMargin(order(300000, [item(100000, 30000, 3)]));

    expect(result.revenue).toBe(300000);
    expect(result.cost).toBe(90000);
    expect(result.margin).toBe(210000);
    expect(result.autoCost).toBe(90000);
    expect(result.usesSnapshot).toBe(false);
    expect(result.marginPercent).toBe(70);
  });

  it('ручной снимок согласован с авто-себестоимостью', () => {
    const items = [item(100000, 30000, 3)];
    const auto = orderMargin(order(300000, items));
    const withSnapshot = orderMargin(order(300000, items, { costSnapshot: auto.autoCost }));

    expect(withSnapshot.cost).toBe(auto.autoCost);
    expect(withSnapshot.margin).toBe(auto.margin);
    expect(withSnapshot.usesSnapshot).toBe(true);
  });

  it('ручной снимок имеет приоритет над позициями', () => {
    const result = orderMargin(order(300000, [item(100000, 30000, 3)], { costSnapshot: 50000 }));

    expect(result.cost).toBe(50000);
    expect(result.autoCost).toBe(90000);
    expect(result.margin).toBe(250000);
    expect(result.usesSnapshot).toBe(true);
  });

  it('нулевая себестоимость даёт маржу, равную доходу', () => {
    const result = orderMargin(order(150000, [item(50000, 0, 3)]));

    expect(result.cost).toBe(0);
    expect(result.margin).toBe(150000);
    expect(result.marginPercent).toBe(100);
  });

  it('пустая позиция и нулевой заказ не делят на ноль', () => {
    const result = orderMargin(order(0, []));
    expect(result.margin).toBe(0);
    expect(result.marginPercent).toBe(0);
  });

  it('отрицательная маржа, когда себестоимость выше дохода', () => {
    const result = orderMargin(order(100000, [item(50000, 40000)], { costSnapshot: 150000 }));

    expect(result.revenue).toBe(100000);
    expect(result.cost).toBe(150000);
    expect(result.margin).toBe(-50000);
    expect(result.marginPercent).toBe(-50);
  });
});

describe('сводка маржи', () => {
  it('суммирует доход, себестоимость и маржу по заказам', () => {
    const orders: MarginOrder[] = [
      order(300000, [item(100000, 30000, 3)]),
      order(100000, [item(50000, 40000)], { costSnapshot: 150000 }),
    ];
    const summary = summarizeMargins(orders);

    expect(summary.revenue).toBe(400000);
    expect(summary.cost).toBe(240000);
    expect(summary.margin).toBe(160000);
    expect(summary.count).toBe(2);
  });

  it('пустой список даёт нули', () => {
    expect(summarizeMargins([])).toEqual({ revenue: 0, cost: 0, margin: 0, count: 0 });
  });
});

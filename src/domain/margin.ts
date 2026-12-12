/**
 * Маржа по заказу: доход от изделий минус их себестоимость.
 *
 * Почему отдельный модуль. Себестоимость — самая хрупкая цифра в приложении:
 * кондитер сверяет по ней цены и решает, стоит ли брать заказ, поэтому
 * ошибка округления здесь подрывает доверие к расчётам сильнее всего. Модуль
 * чистый и не зависит от React и базы — он покрыт юнит-тестами без устройства.
 *
 * Определения (§7 `plans/STAGE-3-CLIENTS.md`):
 *
 * ```
 * доход  = Σ позиций (кол-во × цена) − скидка
 * расход = себестоимость изделий
 * маржа  = доход − расход
 * ```
 *
 * Доставка в маржу НЕ входит: это чужая выручка, и она относится к этапу 5.
 * Поэтому доход считается по позициям (`orders.items_amount` и скидка), а не
 * по итогу заказа, куда доставка уже добавлена.
 *
 * Себестоимость берётся из двух источников:
 *
 * - `orders.cost_snapshot` — снимок, записанный вместе с заказом при оформлении
 *   (ручная себестоимость разовой позиции, этап 3). Он главный: правка позиции
 *   после оформления не должна переписывать прошлую маржу;
 * - авто-расчёт `Σ (order_items.unit_cost × количество)` — запасной путь, когда
 *   снимка нет: заказы, созданные до появления ручной себестоимости.
 *
 * Деньги — только целые копейки. Каждая позиция умножается и округляется
 * один раз — так же, как при записи `cost_snapshot`, поэтому ручная
 * себестоимость и авто-расчёт сходятся копейка в копейку.
 */

import { lineTotalKopecks, roundKopecks, sumKopecks } from './money';
import type { Kopecks } from './money';

/**
 * Позиция заказа в объёме, который нужен марже.
 *
 * `qty` допускает дробные значения (1,5 кг), цена и себестоимость — копейки
 * за единицу. Название не нужно: маржа считается по числам, а подписи
 * строкам даёт карточка заказа.
 */
export interface MarginItem {
  /** Количество: целое для штук, дробное для веса. */
  qty: number;
  /** Копейки за единицу. */
  unitPrice: Kopecks;
  /** Копейки себестоимости за единицу. */
  unitCost: Kopecks;
}

/**
 * Заказ в объёме, который нужен марже.
 *
 * Отдельный минимум полей вместо полного `Order`: видно, какие данные
 * действительно влияют на расчёт, а модуль не зависит от схемы БД.
 */
export interface MarginOrder {
  /** Копейки: снимок стоимости изделий без доставки и скидки. */
  itemsAmount: Kopecks;
  /** Копейки: скидка. */
  discount: Kopecks;
  /** Копейки: снимок себестоимости на момент оформления. Ноль — снимка нет. */
  costSnapshot: Kopecks;
  /** Позиции заказа: нужны для авто-расчёта себестоимости. */
  items: readonly MarginItem[];
}

/** Итог расчёта маржи по заказу. */
export interface OrderMargin {
  /** Доход от изделий: сумма позиций минус скидка. Доставка не входит. */
  revenue: Kopecks;
  /** Себестоимость, принятая в расчёт. */
  cost: Kopecks;
  /** Маржа: доход минус себестоимость. Может быть отрицательной. */
  margin: Kopecks;
  /** Маржа в процентах от дохода, округлённая. Ноль при нулевом доходе. */
  marginPercent: number;
  /** Себестоимость, посчитанная по позициям: для сверки со снимком. */
  autoCost: Kopecks;
  /** Взята ли себестоимость из снимка `cost_snapshot`, а не из позиций. */
  usesSnapshot: boolean;
}

/**
 * Авто-себестоимость: сумма себестоимостей позиций с учётом количества.
 *
 * Итог по строке округляется один раз через `lineTotalKopecks` — тем же
 * способом, каким репозиторий считает `cost_snapshot`. Если считать по-разному,
 * снимок и авто-расчёт разойдутся на копейки, и кондитер увидит две разные
 * себестоимости одного заказа.
 */
export function itemsCostKopecks(items: readonly MarginItem[]): Kopecks {
  return sumKopecks(items.map((item) => lineTotalKopecks(item.qty, item.unitCost)));
}

/** Доход от изделий: сумма позиций минус скидка. Доставка не входит. */
export function marginRevenue(revenue: Pick<MarginOrder, 'itemsAmount' | 'discount'>): Kopecks {
  const items = Math.max(0, Math.trunc(revenue.itemsAmount));
  const discount = Math.max(0, Math.trunc(revenue.discount));
  // Скидка не может «съесть» больше стоимости изделий: отрицательный доход
  // сломал бы процент маржи и сбивал бы с толку на карточке заказа.
  return Math.max(0, items - discount);
}

/**
 * Себестоимость, принятая в расчёт: снимок, если он есть, иначе авто-расчёт.
 *
 * Нулевой снимок означает «снимка нет»: заказы до появления ручной
 * себестоимости записаны без него, и их себестоимость надо посчитать по
 * позициям. Когда все позиции действительно бесплатны, оба пути дают ноль.
 */
export function orderCostKopecks(order: MarginOrder): Kopecks {
  if (order.costSnapshot > 0) return order.costSnapshot;
  return itemsCostKopecks(order.items);
}

/**
 * Считает маржу по заказу.
 *
 * Возвращает и принятую себестоимость, и авто-расчёт отдельными полями:
 * карточке заказа нужно показать «маржа по изделиям» и, при расхождении,
 * дать понять, что в расчёт взята ручная себестоимость.
 */
export function orderMargin(order: MarginOrder): OrderMargin {
  const revenue = marginRevenue(order);
  const autoCost = itemsCostKopecks(order.items);
  const usesSnapshot = order.costSnapshot > 0;
  const cost = usesSnapshot ? order.costSnapshot : autoCost;
  const margin = revenue - cost;

  return {
    revenue,
    cost,
    margin,
    marginPercent: marginPercentOf(revenue, margin),
    autoCost,
    usesSnapshot,
  };
}

/**
 * Маржа в процентах от дохода.
 *
 * При нулевом доходе процента не существует — возвращаем ноль, чтобы на
 * карточке не появлялось «∞ %» или деление на ноль.
 */
function marginPercentOf(revenue: Kopecks, margin: Kopecks): number {
  if (revenue <= 0) return 0;
  return roundKopecks((margin / revenue) * 100);
}

/**
 * Сводит маржу нескольких заказов.
 *
 * Нужно для списков и финансовой сводки: одна строка «доход / себестоимость /
 * маржа» по всем заказам.
 */
export interface MarginSummary {
  /** Суммарный доход по изделиям. */
  revenue: Kopecks;
  /** Суммарная себестоимость. */
  cost: Kopecks;
  /** Суммарная маржа. */
  margin: Kopecks;
  /** Количество заказов в сводке. */
  count: number;
}

/** Считает сводку по списку заказов. */
export function summarizeMargins(orders: readonly MarginOrder[]): MarginSummary {
  const margins = orders.map(orderMargin);

  return {
    revenue: sumKopecks(margins.map((margin) => margin.revenue)),
    cost: sumKopecks(margins.map((margin) => margin.cost)),
    margin: sumKopecks(margins.map((margin) => margin.margin)),
    count: margins.length,
  };
}

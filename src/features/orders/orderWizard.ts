import type { ClientOption } from '@/data/repositories/clients';
import type { ProductOption } from '@/data/repositories/products';
import {
  computeOrderTotals,
  type CreateOrderInput,
  type CreateOrderItemInput,
} from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { fulfillmentSchema, paymentMethodSchema, unitSchema } from '@/data/repositories/validation';
import { calculateOrderBalance } from '@/domain/balance';
import {
  formatKopecks,
  lineTotalKopecks,
  parseAmountToKopecks,
  percentOfKopecks,
} from '@/domain/money';
import { isDateOnly, parseDateOnly, toDateOnly, type DateOnly } from '@/lib/dates';

export const WIZARD_STEPS = ['Клиент', 'Позиции', 'Получение и оплата'] as const;
export type WizardStep = 0 | 1 | 2;

export interface WizardItem {
  productId: string | null;
  name: string;
  qty: string;
  unit: CreateOrderItemInput['unit'];
  unitPrice: string;
}

export interface OrderDraft {
  client: ClientOption | null;
  items: WizardItem[];
  dueDate: DateOnly;
  dueTime: string;
  fulfillment: CreateOrderInput['fulfillment'];
  delivery: { addressText: string; windowFrom: string; windowTo: string; cost: string };
  discount: string;
  note: string;
  prepayment: {
    amount: string;
    method: NonNullable<CreateOrderInput['prepayment']>['method'];
    date: DateOnly;
    time: string;
    note: string;
  };
}

export type WizardField =
  | 'client'
  | 'items'
  | 'dueDate'
  | 'dueTime'
  | 'fulfillment'
  | 'discount'
  | 'total'
  | `items.${number}.${'name' | 'qty' | 'unit' | 'unitPrice'}`
  | `delivery.${keyof OrderDraft['delivery']}`
  | `prepayment.${'amount' | 'method' | 'date' | 'time'}`;
export type WizardIssue = { step: WizardStep; field: WizardField; message: string };

function localTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function newOrderDraft(dueDate: unknown, now: Date): OrderDraft {
  const localDay = toDateOnly(now);
  return {
    client: null,
    items: [],
    dueDate: isDateOnly(dueDate) ? dueDate : localDay,
    dueTime: '',
    fulfillment: 'pickup',
    delivery: { addressText: '', windowFrom: '', windowTo: '', cost: '' },
    discount: '',
    note: '',
    prepayment: { amount: '', method: 'cash', date: localDay, time: localTime(now), note: '' },
  };
}

export function previousWizardStep(step: WizardStep): WizardStep | null {
  return step === 2 ? 1 : step === 1 ? 0 : null;
}

export function nextWizardStep(step: WizardStep, issues: readonly WizardIssue[]): WizardStep {
  if (issues.some((issue) => issue.step === step)) return step;
  return step === 0 ? 1 : 2;
}

export function changeDraftClient(draft: OrderDraft, client: ClientOption | null): OrderDraft {
  if (draft.client?.id === client?.id) return { ...draft, client };
  return {
    ...draft,
    client,
    delivery: { ...draft.delivery, addressText: '', windowFrom: '', windowTo: '' },
  };
}

export function changeDraftFulfillment(
  draft: OrderDraft,
  fulfillment: OrderDraft['fulfillment'],
): OrderDraft {
  const delivery =
    fulfillment === 'pickup'
      ? { addressText: '', windowFrom: '', windowTo: '', cost: '' }
      : draft.delivery;
  return { ...draft, fulfillment, delivery };
}

export function newWizardItem(product?: ProductOption): WizardItem {
  return {
    productId: product?.id ?? null,
    name: product?.name ?? '',
    qty: '1',
    unit: 'pcs',
    unitPrice: product ? formatKopecks(product.basePrice, { withSymbol: false }) : '',
  };
}

const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const optionalText = (text: string) => text.trim() || undefined;

// Guard the repository's safe-integer boundary, including the sign of inputs
// that the domain rounds to zero (for example, -0,001).
export function nonNegativeDraftMoney(text: string): number | null {
  const value = parseAmountToKopecks(text);
  // The parser may return zero on arithmetic overflow. A genuine rounded
  // zero can't have a nonzero integer part, even in a grouped RUB input.
  const overflowToZero = value === 0 && /[1-9]/.test(text.split(/[,.]/, 1)[0] ?? '');
  return value !== null &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    !text.includes('-') &&
    !overflowToZero
    ? value
    : null;
}

function optionalMoney(text: string): number | null {
  return text.trim() ? nonNegativeDraftMoney(text) : 0;
}

function paidMoment(date: DateOnly, time: string): string | null {
  const day = parseDateOnly(date);
  if (!day || !timePattern.test(time)) return null;
  day.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  // Don't shift a nonexistent local time (e.g. when clocks spring forward).
  return toDateOnly(day) === date && localTime(day) === time ? day.toISOString() : null;
}

function itemNumbers(item: WizardItem) {
  const raw = item.qty.trim().replace(',', '.');
  const quantity = /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) ? Number(raw) : NaN;
  const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : null;
  const unitPrice = nonNegativeDraftMoney(item.unitPrice);
  let lineTotal: number | null = null;
  if (qty !== null && unitPrice !== null && Number.isFinite(qty * unitPrice)) {
    const total = lineTotalKopecks(qty, unitPrice);
    if (Number.isSafeInteger(total)) lineTotal = total;
  }
  return { qty, unitPrice, lineTotal };
}

/** Shared parse/validation pass for line previews, step gates and final submission. */
export function evaluateOrderDraft(
  draft: OrderDraft,
  today: DateOnly,
  prepaymentThreshold: number,
) {
  const issues: WizardIssue[] = [];
  function issue(step: WizardStep, field: WizardField, message: string) {
    issues.push({ step, field, message });
  }

  const clientId = draft.client?.id;
  if (!clientId) issue(0, 'client', 'Выберите или добавьте клиента.');

  if (draft.items.length === 0) issue(1, 'items', 'Добавьте хотя бы одну позицию.');
  const items: CreateOrderItemInput[] = [];
  const lineTotals = draft.items.map((item, index) => {
    const { qty, unitPrice, lineTotal } = itemNumbers(item);
    const name = item.name.trim();
    const validUnit = unitSchema.safeParse(item.unit).success;
    if (!name) issue(1, `items.${index}.name`, 'Введите название позиции.');
    if (qty === null) issue(1, `items.${index}.qty`, 'Введите количество больше нуля.');
    if (!validUnit) issue(1, `items.${index}.unit`, 'Выберите единицу измерения.');
    if (unitPrice === null) issue(1, `items.${index}.unitPrice`, 'Введите цену от 0 ₽.');
    else if (qty !== null && lineTotal === null) {
      issue(1, `items.${index}.unitPrice`, 'Сумма позиции слишком велика.');
    }
    if (qty !== null && unitPrice !== null && lineTotal !== null) {
      items.push({ productId: item.productId, name, qty, unit: item.unit, unitPrice });
    }
    return lineTotal;
  });
  const { itemsAmount } = computeOrderTotals(items, 0, 0);
  if (!Number.isSafeInteger(itemsAmount)) issue(1, 'items', 'Сумма позиций слишком велика.');

  if (!isDateOnly(draft.dueDate)) issue(2, 'dueDate', 'Укажите существующую календарную дату.');
  const dueTime = optionalText(draft.dueTime);
  if (dueTime && !timePattern.test(dueTime)) issue(2, 'dueTime', 'Укажите время в формате ЧЧ:ММ.');
  if (!fulfillmentSchema.safeParse(draft.fulfillment).success) {
    issue(2, 'fulfillment', 'Выберите способ получения.');
  }

  const discount = optionalMoney(draft.discount);
  if (discount === null) issue(2, 'discount', 'Введите скидку от 0 ₽.');
  else if (discount > itemsAmount) issue(2, 'discount', 'Скидка не может превышать сумму позиций.');

  let delivery: CreateOrderInput['delivery'];
  let deliveryCost: number | null = 0;
  if (draft.fulfillment === 'delivery') {
    const addressText = draft.delivery.addressText.trim();
    const windowFrom = optionalText(draft.delivery.windowFrom);
    const windowTo = optionalText(draft.delivery.windowTo);
    if (!addressText) issue(2, 'delivery.addressText', 'Введите адрес доставки.');
    if (windowFrom && !timePattern.test(windowFrom)) {
      issue(2, 'delivery.windowFrom', 'Укажите время в формате ЧЧ:ММ.');
    }
    if (windowTo && !timePattern.test(windowTo)) {
      issue(2, 'delivery.windowTo', 'Укажите время в формате ЧЧ:ММ.');
    }
    if (windowFrom && !windowTo) issue(2, 'delivery.windowTo', 'Укажите конец окна доставки.');
    if (windowTo && !windowFrom) issue(2, 'delivery.windowFrom', 'Укажите начало окна доставки.');
    if (
      windowFrom &&
      windowTo &&
      timePattern.test(windowFrom) &&
      timePattern.test(windowTo) &&
      windowFrom >= windowTo
    ) {
      issue(2, 'delivery.windowTo', 'Конец окна должен быть позже начала.');
    }
    deliveryCost = optionalMoney(draft.delivery.cost);
    if (deliveryCost === null) issue(2, 'delivery.cost', 'Введите стоимость доставки от 0 ₽.');
    delivery = { addressText, windowFrom, windowTo, cost: deliveryCost };
  }

  const total =
    items.length === draft.items.length &&
    items.length > 0 &&
    Number.isSafeInteger(itemsAmount) &&
    discount !== null &&
    discount <= itemsAmount &&
    deliveryCost !== null
      ? computeOrderTotals(items, discount, deliveryCost).totalAmount
      : null;
  const totalAmount = total !== null && Number.isSafeInteger(total) ? total : null;
  if (total !== null && totalAmount === null) issue(2, 'total', 'Итог заказа слишком велик.');

  let prepayment: CreateOrderInput['prepayment'];
  let paymentAmount: number | null = 0;
  if (draft.prepayment.amount.trim()) {
    const { date, time, method, note } = draft.prepayment;
    const amount = nonNegativeDraftMoney(draft.prepayment.amount);
    paymentAmount = amount !== null && amount > 0 ? amount : null;
    if (paymentAmount === null)
      issue(2, 'prepayment.amount', 'Введите сумму больше 0 ₽ или оставьте поле пустым.');
    if (!paymentMethodSchema.safeParse(method).success)
      issue(2, 'prepayment.method', 'Выберите способ оплаты.');
    const paidAt = paidMoment(date, time.trim());
    if (!isDateOnly(date)) issue(2, 'prepayment.date', 'Укажите существующую дату оплаты.');
    if (!timePattern.test(time.trim()))
      issue(2, 'prepayment.time', 'Укажите время в формате ЧЧ:ММ.');
    else if (!paidAt && isDateOnly(date))
      issue(2, 'prepayment.time', 'Укажите существующее местное время.');
    if (paymentAmount !== null && paidAt)
      prepayment = { amount: paymentAmount, paidAt, method, note: optionalText(note) };
  }

  const balance =
    totalAmount === null || paymentAmount === null
      ? null
      : calculateOrderBalance(
          {
            totalAmount,
            dueDate: isDateOnly(draft.dueDate) ? draft.dueDate : today,
            payments: paymentAmount > 0 ? [{ amount: paymentAmount }] : [],
          },
          today,
        );
  const suggestedPrepayment =
    totalAmount !== null && prepaymentThreshold > 0
      ? percentOfKopecks(totalAmount, prepaymentThreshold)
      : null;
  const input: CreateOrderInput | null =
    issues.length === 0 && clientId
      ? {
          clientId,
          items,
          dueDate: draft.dueDate,
          dueTime,
          fulfillment: draft.fulfillment,
          delivery,
          discount,
          note: optionalText(draft.note),
          prepayment,
        }
      : null;
  return {
    issues,
    input,
    lineTotals,
    itemsAmount: Number.isSafeInteger(itemsAmount) ? itemsAmount : null,
    discount,
    deliveryCost,
    totalAmount,
    balance,
    suggestedPrepayment,
  };
}

export type OrderDraftEvaluation = ReturnType<typeof evaluateOrderDraft>;

export function orderWizardError(error: unknown, target: 'заказ' | 'клиента' | 'изделие'): string {
  if (error instanceof RepositoryError) {
    switch (error.code) {
      case 'validation':
        return error.message;
      case 'not_found':
        return `${error.message}. Проверьте актуальность выбранных данных.`;
      case 'conflict':
        return 'Данные изменились. Проверьте выбранные записи и повторите сохранение.';
      case 'needs_acknowledgement':
        return 'Запись не выполнена: требуется дополнительное подтверждение.';
      case 'storage':
        break;
    }
  }
  return `Не удалось сохранить ${target}. Введённые данные не потеряны — попробуйте ещё раз.`;
}

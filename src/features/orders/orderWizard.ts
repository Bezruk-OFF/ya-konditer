import type { ClientAddressView } from '@/data/repositories/addresses';
import type { ClientOption } from '@/data/repositories/clients';
import type { ProductOption } from '@/data/repositories/products';
import {
  computeOrderTotals,
  type CreateOrderInput,
  type CreateOrderItemInput,
  type OrderDetail,
  type UpdateOrderInput,
} from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { fulfillmentSchema, paymentMethodSchema, unitSchema } from '@/data/repositories/validation';
import { calculateOrderBalance } from '@/domain/balance';
import { formatKopecks, lineTotalKopecks, parseAmountToKopecks } from '@/domain/money';
import { suggestedPrepayment as suggestPrepayment } from '@/domain/prepayment';
import type { PrepaymentThreshold } from '@/domain/prepayment';
import { isDateOnly, parseDateOnly, toDateOnly, type DateOnly } from '@/lib/dates';

export const WIZARD_STEPS = ['Клиент', 'Позиции', 'Получение и оплата'] as const;
export type WizardStep = 0 | 1 | 2;

export interface WizardItem {
  productId: string | null;
  name: string;
  qty: string;
  unit: CreateOrderItemInput['unit'];
  unitPrice: string;
  /**
   * Себестоимость за единицу (этап 3, §7). Текст формы, как `unitPrice`;
   * пустое поле даёт 0. В сумму заказа не входит — нужна снимку и марже.
   * Для изделия с активным рецептом подставляется авто-значением (этап 4, §7.3).
   */
  unitCost: string;
  /**
   * Источник себестоимости для показа (этап 4, §7.3). `'recipe'` — значение
   * подставлено из активного рецепта изделия. Это только метаданные отображения
   * подписи «из рецепта»: в снимок заказа (`order_items.unit_cost`) не попадает,
   * а сборка [`evaluateOrderDraft()`](#) выхода `CreateOrderItemInput` не меняет.
   * Ручная правка поля снимает метку.
   */
  unitCostSource?: 'recipe';
}

export interface OrderDraft {
  client: ClientOption | null;
  items: WizardItem[];
  dueDate: DateOnly;
  dueTime: string;
  fulfillment: CreateOrderInput['fulfillment'];
  /**
   * Доставка. `addressId` — ссылка на выбранный адрес из книги клиента либо
   * `null` при ручном вводе. `addressText` — снимок текста на момент заказа:
   * правка адреса в книге не переписывает уже созданный заказ (решение №9).
   */
  delivery: {
    addressId: string | null;
    addressText: string;
    windowFrom: string;
    windowTo: string;
    cost: string;
  };
  discount: string;
  /** Необязательный повод заказа (решение №7); свободный текст. */
  reason: string;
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
  | 'reason'
  | `items.${number}.${'name' | 'qty' | 'unit' | 'unitPrice' | 'unitCost'}`
  | `delivery.${keyof OrderDraft['delivery']}`
  | `prepayment.${'amount' | 'method' | 'date' | 'time'}`;
export type WizardIssue = { step: WizardStep; field: WizardField; message: string };

function localTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function newOrderDraft(
  dueDate: unknown,
  now: Date,
  client: ClientOption | null = null,
): OrderDraft {
  const localDay = toDateOnly(now);
  return {
    client,
    items: [],
    dueDate: isDateOnly(dueDate) ? dueDate : localDay,
    dueTime: '',
    fulfillment: 'pickup',
    delivery: { addressId: null, addressText: '', windowFrom: '', windowTo: '', cost: '' },
    discount: '',
    reason: '',
    note: '',
    prepayment: { amount: '', method: 'cash', date: localDay, time: localTime(now), note: '' },
  };
}

/**
 * Строит черновик мастера из карточки заказа (правка №1).
 *
 * Черновик — тот же тип [`OrderDraft`](#), поэтому шаги мастера и
 * [`evaluateOrderDraft()`](#) переиспользуются без изменений. Шаг клиента не
 * показывается (смена клиента запрещена в v1), но поле `client` заполняется,
 * чтобы `evaluateOrderDraft` не ругался. Платежи редактированием не трогаются,
 * поэтому `prepayment` — пустой блок. Деньги переносятся текстом без символа
 * валюты — тем же способом, как их принимает [`nonNegativeDraftMoney()`](#).
 */
export function orderDraftFromDetail(detail: OrderDetail): OrderDraft {
  const money = (value: number) => formatKopecks(value, { withSymbol: false });
  const optionalText = (value: string | null) => value ?? '';

  return {
    client:
      detail.client === null
        ? null
        : { id: detail.client.id, name: detail.client.name, phone: detail.client.phone },
    items: detail.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      qty: String(item.qty),
      unit: item.unit,
      unitPrice: money(item.unitPrice),
      unitCost: money(item.unitCost),
    })),
    dueDate: detail.dueDate,
    dueTime: detail.dueTime ?? '',
    fulfillment: detail.fulfillment,
    delivery: {
      addressId: detail.delivery.addressId,
      addressText: optionalText(detail.delivery.addressText),
      windowFrom: optionalText(detail.delivery.windowFrom),
      windowTo: optionalText(detail.delivery.windowTo),
      cost: detail.delivery.cost > 0 ? money(detail.delivery.cost) : '',
    },
    discount: detail.discount > 0 ? money(detail.discount) : '',
    reason: optionalText(detail.reason),
    note: optionalText(detail.note),
    prepayment: { amount: '', method: 'cash', date: detail.dueDate, time: '', note: '' },
  };
}

/**
 * Тонкий адаптер оценки мастера к входу обновления: отбрасывает `clientId`
 * (смена клиента запрещена) и `prepayment` (платежи — исторический факт).
 */
export function updateInputFromEvaluation(input: CreateOrderInput): UpdateOrderInput {
  return {
    items: input.items,
    dueDate: input.dueDate,
    dueTime: input.dueTime ?? null,
    fulfillment: input.fulfillment,
    delivery: input.delivery ?? null,
    discount: input.discount ?? 0,
    reason: input.reason ?? null,
    note: input.note ?? null,
  };
}

export function previousWizardStep(step: WizardStep): WizardStep | null {
  return step === 2 ? 1 : step === 1 ? 0 : null;
}

/**
 * Стартовый шаг мастера.
 *
 * Если клиент известен заранее (заказ открыт из карточки клиента), шаг выбора
 * клиента пропускается — мастер начинается сразу с подбора изделий (дефект H).
 */
export function initialWizardStep(client: ClientOption | null): WizardStep {
  return client === null ? 0 : 1;
}

export function nextWizardStep(step: WizardStep, issues: readonly WizardIssue[]): WizardStep {
  if (issues.some((issue) => issue.step === step)) return step;
  return step === 0 ? 1 : 2;
}

export function changeDraftClient(draft: OrderDraft, client: ClientOption | null): OrderDraft {
  if (draft.client?.id === client?.id) return { ...draft, client };
  // Сменился клиент — прежняя адресная книга к нему не относится: снимаем
  // ссылку и текст, чтобы адрес не «переехал» из карточки другого клиента.
  return {
    ...draft,
    client,
    delivery: { ...draft.delivery, addressId: null, addressText: '', windowFrom: '', windowTo: '' },
  };
}

export function changeDraftFulfillment(
  draft: OrderDraft,
  fulfillment: OrderDraft['fulfillment'],
): OrderDraft {
  const delivery =
    fulfillment === 'pickup'
      ? { addressId: null, addressText: '', windowFrom: '', windowTo: '', cost: '' }
      : draft.delivery;
  return { ...draft, fulfillment, delivery };
}

/**
 * Снимок текста адреса для заказа.
 *
 * Адрес книги и его детали складываются в одну строку: заказ хранит ровно
 * текст (`orders.delivery_address_text`), а правка адреса в книге его не
 * меняет. Детали показываются по-человечески («подъезд 2»), а не «2».
 */
export function addressSnapshotText(
  address: Pick<ClientAddressView, 'address' | 'entrance' | 'floor' | 'intercom' | 'comment'>,
): string {
  return [
    address.address.trim(),
    address.entrance?.trim() ? `подъезд ${address.entrance.trim()}` : null,
    address.floor?.trim() ? `этаж ${address.floor.trim()}` : null,
    address.intercom?.trim() ? `код ${address.intercom.trim()}` : null,
    address.comment?.trim() ? address.comment.trim() : null,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(', ');
}

/**
 * Выбирает адрес из книги клиента: фиксирует снимок текста и ссылку.
 *
 * `null` («ввести адрес вручную») очищает и ссылку, и текст. Окно доставки и
 * стоимость не трогаются — это отдельные поля формы, а не часть адреса.
 */
export function selectDraftAddress(
  draft: OrderDraft,
  address: ClientAddressView | null,
): OrderDraft {
  return {
    ...draft,
    delivery: {
      ...draft.delivery,
      addressId: address?.id ?? null,
      addressText: address === null ? '' : addressSnapshotText(address),
    },
  };
}

/**
 * Ручная правка текста адреса.
 *
 * Отвязанное от книги значение больше не соответствует сохранённому адресу,
 * поэтому ссылка `addressId` снимается: заказ опирается только на снимок.
 */
export function editDraftAddressText(draft: OrderDraft, text: string): OrderDraft {
  return { ...draft, delivery: { ...draft.delivery, addressId: null, addressText: text } };
}

export function newWizardItem(product?: ProductOption): WizardItem {
  return {
    productId: product?.id ?? null,
    name: product?.name ?? '',
    qty: '1',
    unit: 'pcs',
    unitPrice: product ? formatKopecks(product.basePrice, { withSymbol: false }) : '',
    // Себестоимость здесь не задаётся: при наличии активного рецепта её подставит
    // поле позиции (этап 4, §7.3), иначе — ручной ввод (мини-этап 3.2). Метку
    // `unitCostSource` не пишем, чтобы дефолты позиции оставались прежними.
    unitCost: '',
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
  threshold: PrepaymentThreshold,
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
    // Себестоимость не входит в сумму заказа: она нужна только снимку и марже.
    // Пустое поле — ноль (целевой сценарий §10.2 п.4), а не «нет данных».
    const unitCost = item.unitCost.trim() ? nonNegativeDraftMoney(item.unitCost) : 0;
    if (!name) issue(1, `items.${index}.name`, 'Введите название позиции.');
    if (qty === null) issue(1, `items.${index}.qty`, 'Введите количество больше нуля.');
    if (!validUnit) issue(1, `items.${index}.unit`, 'Выберите единицу измерения.');
    if (unitPrice === null) issue(1, `items.${index}.unitPrice`, 'Введите цену от 0 ₽.');
    else if (qty !== null && lineTotal === null) {
      issue(1, `items.${index}.unitPrice`, 'Сумма позиции слишком велика.');
    }
    if (unitCost === null) issue(1, `items.${index}.unitCost`, 'Введите себестоимость от 0 ₽.');
    else if (qty !== null && !Number.isSafeInteger(lineTotalKopecks(qty, unitCost))) {
      issue(1, `items.${index}.unitCost`, 'Себестоимость позиции слишком велика.');
    }
    if (qty !== null && unitPrice !== null && lineTotal !== null) {
      items.push({
        productId: item.productId,
        name,
        qty,
        unit: item.unit,
        unitPrice,
        unitCost: unitCost ?? 0,
      });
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
    delivery = {
      addressId: draft.delivery.addressId ?? null,
      addressText,
      windowFrom,
      windowTo,
      cost: deliveryCost,
    };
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
  const suggestedPrepayment = suggestPrepayment(totalAmount, threshold);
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
          reason: optionalText(draft.reason),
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

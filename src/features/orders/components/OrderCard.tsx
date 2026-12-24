import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type TextStyle } from 'react-native';

import type { OrderBalance } from '@/domain/balance';
import { formatKopecks } from '@/domain/money';
import { DEFAULT_REMINDER_HOUR } from '@/domain/orderReminders';
import { canEditField, orderEditPolicy } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import type { TaxSettings } from '@/domain/tax';
import { OrderExpensesBlock } from '@/features/finance/components/OrderExpensesBlock';
import { formatDateTime, formatLongDate } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { isTimeOnly } from '@/lib/time';
import type { Fulfillment, PaymentMethod, Unit } from '@/data/schema';
import type { OrderDetail } from '@/data/repositories/shared';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Field } from '@/ui/Field';
import { MoneyText } from '@/ui/MoneyText';
import { StatusBadge } from '@/ui/StatusBadge';
import { TimeField } from '@/ui/TimeField';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  MARGIN_NOTE,
  itemMarginKopecks,
  orderActionLabel,
  orderBalanceLines,
  orderMarginLines,
  type MarginLine,
  type OrderReminderView,
} from '../orderCard';
import { OrderContacts } from './OrderContacts';

/**
 * Карточка заказа (§6 `plans/STAGE-2-ORDERS.md`; порядок блоков — EDIT-19).
 *
 * Читается сверху вниз как один сценарий: кто клиент и как связаться → что
 * заказано и сколько это стоит (состав, доставка, скидка, итог) → зачем (повод)
 * → заметка → напоминания → дополнительные затраты → чистая прибыль → действия.
 *
 * Компонент презентационный: подтверждения и запись принадлежат экрану, действия
 * приходят готовыми (`actions`), а деньги — готовым доменным балансом. Кнопок вне
 * автомата статусов нет: набор считает чистый модуль [`orderCard`](../orderCard.ts:1)
 * по домену переходов.
 */

/**
 * Видимость блока «Маржа» (EDIT-19 §7, п. 1).
 *
 * Решение архитектора: блок «Маржа по изделиям» — валидная информация (решения
 * №21/№29), но на экране пока не нужна. Он **не удаляется**: модель
 * [`orderMarginLines()`](../orderCard.ts:166) и её тесты сохраняются, включение
 * обратно — одна строка. Флаг выключен по умолчанию.
 */
// Тип `boolean`, а не литерал `false`: булев тип снимает ложное сужение
// «условие всегда ложно» и оставляет включение обратно однострочным.
const SHOW_ORDER_MARGIN_BLOCK: boolean = false;

/** Подписи способа получения. Локальны для карточки, не правило перехода. */
const FULFILLMENT_LABELS: Record<Fulfillment, string> = {
  pickup: 'Самовывоз',
  delivery: 'Доставка',
};

/** Подписи способа оплаты. */
const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Наличные',
  card: 'Карта',
  sbp: 'СБП',
  other: 'Другое',
};

/** Подписи единиц измерения. */
const UNIT_LABELS: Record<Unit, string> = {
  pcs: 'шт',
  kg: 'кг',
  g: 'г',
  l: 'л',
  ml: 'мл',
};

/**
 * Цвет процента маржинальности по смыслу строки: не только формой, но и цветом.
 *
 * ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): прежний модульный `PERCENT_TONES` брал
 * цвета из статической палитры. Теперь тона строятся из runtime-палитры.
 */
function percentTones(palette: ThemeValue['palette']): Record<MarginLine['tone'], TextStyle> {
  return {
    default: { color: palette.cocoa900 },
    muted: { color: palette.textMuted },
    success: { color: palette.success },
    danger: { color: palette.danger },
  };
}

/** Действия карточки: набор определяется автоматом статусов, не экраном. */
export interface OrderCardActionsView {
  primary: OrderStatus | null;
  canCancel: boolean;
  canAddPayment: boolean;
  /** Правило домена «можно редактировать» (`orderEditPolicy`). */
  canEdit: boolean;
}

export type OrderCardProps = {
  /** Полная карточка заказа и её готовый баланс. */
  order: OrderDetail;
  balance: OrderBalance;
  actions: OrderCardActionsView;
  /** Запрос перехода в статус; экран решает про подтверждение. */
  onStatusPress: (status: OrderStatus) => void;
  /** Открывает форму доплаты. */
  onAddPayment: () => void;
  /**
   * Открывает экран редактирования заказа. Кнопка «Редактировать» переехала в
   * шапку экрана ([EDIT-18](../../../plans/EDIT-18-NAV-HEADERS.md:1)), поэтому в
   * CTA карточки проп не используется; сохранён для совместимости вызывающего кода.
   */
  onEdit?: () => void;
  /**
   * Открывает карточку клиента. Ссылка «Открыть клиента» из шапки убрана
   * (EDIT-19 §1), имя клиента — простой текст; проп сохранён (EDIT-19 §7, п. 3).
   */
  onOpenClient?: (clientId: string) => void;
  /** Сообщение об ошибке открытия контактной ссылки. */
  onLinkError?: (message: string) => void;
  /**
   * Локальный «сегодня»: без него блок «Дополнительные затраты заказа» не
   * показывается. Карточка — презентационная, поэтому день приходит от экрана.
   */
  today?: DateOnly;
  /**
   * Настройки налога из ЛК (`tax_mode`, ставки) для предварительной чистой
   * прибыли по заказу (мини-правка 5-3, пункт 4). Тип клиента берётся из
   * снимка заказа, а не из этого входа.
   */
  taxSettings?: TaxSettings;
  /** Настройка `tax_in_net_profit`: вычитать ли налог из предварительной прибыли. */
  taxInNetProfit?: boolean;
  /**
   * Готовая модель блока «Напоминания» (§9.1). Состояние считает чистая функция
   * [`orderReminderView()`](../orderCard.ts:1) по домену; карточка лишь рисует
   * его текстом. Без модели блок не показывается.
   */
  reminder?: OrderReminderView;
  /**
   * Запись флага напоминания заказа (правка №6): `orders.update(id, { reminderEnabled })`.
   * Без обработчика блок настройки не показывается.
   */
  onReminderEnabledChange?: (value: boolean) => void;
  /** Запись числа дней до срока (`orders.update(id, { reminderDaysBefore })`). */
  onReminderDaysChange?: (value: number) => void;
  /**
   * Запись времени напоминания `HH:mm` (правка №15, EDIT-20):
   * `orders.update(id, { reminderTime })`. Пустая строка — «использовать дефолт
   * 12:00» (репозиторий нормализует пустое в `NULL`). Без обработчика поле
   * времени не показывается.
   */
  onReminderTimeChange?: (value: string) => void;
  /** Ошибка записи per-order настройки; показывается под полями дней и времени. */
  reminderError?: string | null;
  /** Идёт запись: блокирует действия, чтобы не отправить дважды. */
  busy?: boolean;
};

export function OrderCard({
  order,
  balance,
  actions,
  onStatusPress,
  onAddPayment,
  onOpenClient,
  onLinkError,
  today,
  taxSettings,
  taxInNetProfit = true,
  onReminderEnabledChange,
  onReminderDaysChange,
  onReminderTimeChange,
  reminderError,
  busy = false,
}: OrderCardProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили, тона и цвета Switch — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const percentToneMap = percentTones(theme.palette);
  const clientName =
    order.client?.name.trim() === '' || order.client === null ? 'Без имени' : order.client.name;
  const time = order.dueTime === null ? '' : `, ${order.dueTime}`;
  const moneyLines = orderBalanceLines(balance);
  const marginLines = orderMarginLines(order);
  // Переход в карточку клиента доступен, когда клиент есть и экран дал обработчик.
  const canOpenClient = order.client !== null && onOpenClient !== undefined;

  // Раскрытие платежей из строки «Оплачено» в «Итого» (EDIT-19 §2, п. 2):
  // список — это UI-состояние, формулы баланса не меняются.
  const [showPayments, setShowPayments] = useState(false);
  // Разворот доставки в «Составе заказа»: свёрнутая строка — стоимость,
  // разворот — адрес и окно (EDIT-19 §2, п. 4).
  const [showDelivery, setShowDelivery] = useState(false);

  // Блок настройки показывается, только если политика домена открывает поле
  // `reminders`: у завершённых заказов оно скрыто, как и у отменённых (правка №6).
  const reminderPolicy = orderEditPolicy(order.status);
  const canConfigureReminders =
    canEditField(reminderPolicy, 'reminders') && onReminderEnabledChange !== undefined;

  // Подсказка-дефолт для поля времени напоминания — из доменной константы
  // (правка №15, EDIT-20): «12:00». Значение не дублируем строкой в компоненте.
  const defaultReminderTime = `${String(DEFAULT_REMINDER_HOUR).padStart(2, '0')}:00`;

  // Черновик числа дней: `null` — «пользователь ещё не правил», тогда поле
  // показывает значение из карточки. Производное значение вместо синхронизации
  // эффектом: `setState` в теле эффекта запрещён правилом react-hooks.
  const [editedDays, setEditedDays] = useState<string | null>(null);
  const daysDraft = editedDays ?? String(order.reminderDaysBefore);

  /** Фиксирует введённое число дней: целое ≥ 0, иначе черновик сохраняется. */
  const commitDays = () => {
    if (editedDays === null) return;
    const trimmed = editedDays.trim();
    if (!/^\d+$/.test(trimmed)) return;
    const value = Number(trimmed);
    if (!Number.isSafeInteger(value) || value < 0) return;
    setEditedDays(null);
    if (value !== order.reminderDaysBefore) onReminderDaysChange?.(value);
  };

  // Черновик времени напоминания: `null` — «пользователь ещё не правил», тогда
  // поле показывает сохранённое `order.reminderTime`. Пустое значение означает
  // дефолт 12:00, поэтому пустая строка не подменяется значением-дефолтом —
  // подсказка-дефолт показывается плейсхолдером, а не текстом поля.
  const [editedReminderTime, setEditedReminderTime] = useState<string | null>(null);
  const reminderTimeDraft = editedReminderTime ?? order.reminderTime ?? '';

  /**
   * Фиксирует введённое время напоминания (правка №15, EDIT-20).
   *
   * Пустое значение — осознанный сброс на дефолт домена (12:00): отправляем
   * пустую строку, репозиторий нормализует её в `NULL`. Невалидное `HH:mm`
   * (например, «9» или «25:00») не сохраняем — черновик остаётся, чтобы
   * пользователь договорил ввод; маска-двоеточие работает во время набора.
   * Запись идёт через тот же механизм, что дни и флаг (runReminderUpdate).
   */
  const commitReminderTime = () => {
    if (editedReminderTime === null) return;
    const trimmed = editedReminderTime.trim();
    if (trimmed !== '' && !isTimeOnly(trimmed)) return;
    setEditedReminderTime(null);
    const current = order.reminderTime ?? '';
    if (trimmed !== current) onReminderTimeChange?.(trimmed);
  };

  return (
    <View style={styles.container}>
      <Card>
        {/* 1. Клиент: имя + статус + контакты одним блоком (EDIT-19 §1, п. 1). */}
        <View style={styles.head}>
          <View style={styles.headInfo}>
            {/*
              Тап по имени открывает карточку клиента (восстановлено по визуальному
              гейту). Ссылки-подсказки «Открыть клиента ›» нет — имя остаётся именем.
            */}
            {canOpenClient ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Открыть карточку клиента ${clientName}`}
                accessibilityHint="Откроет карточку клиента с контактами и историей заказов"
                hitSlop={hitSlopSize / 4}
                onPress={() => onOpenClient?.(order.clientId)}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <Text style={styles.client}>
                  {clientName}
                  {order.client?.archived === true ? ' (архив)' : ''}
                </Text>
              </Pressable>
            ) : (
              <Text style={styles.client}>
                {clientName}
                {order.client?.archived === true ? ' (архив)' : ''}
              </Text>
            )}
            <Text style={styles.meta}>
              {formatLongDate(order.dueDate)}
              {time} · {FULFILLMENT_LABELS[order.fulfillment]}
            </Text>
            {/* Контакты встроены в шапку: отдельного блока «Связь с клиентом» нет. */}
            {order.client !== null ? (
              <View style={styles.contacts}>
                <OrderContacts client={order.client} onOpenError={onLinkError} />
              </View>
            ) : null}
          </View>
          <StatusBadge status={order.status} />
        </View>

        {/* 2. Состав заказа: позиции → доставка (свёрнута) → скидка (последней). */}
        <View style={styles.block}>
          <Text style={styles.blockTitle}>Состав заказа</Text>
          {order.items.length === 0 ? (
            <Text style={styles.meta}>Позиции не указаны.</Text>
          ) : (
            order.items.map((item) => {
              // Себестоимость и маржу позиции показываем только когда себестоимость
              // задана: при нуле строки не несут смысла и только шумят в карточке.
              const itemMargin = item.unitCost > 0 ? itemMarginKopecks(item) : null;
              return (
                <View key={item.id} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.text}>{item.name}</Text>
                    <Text style={styles.meta}>
                      {item.qty} {UNIT_LABELS[item.unit]} ×{' '}
                      <MoneyText value={item.unitPrice} style={styles.meta} />
                    </Text>
                    {/* Себестоимость и маржа изделия — раздельными строками (EDIT-19 §1). */}
                    {itemMargin !== null ? (
                      <>
                        <Text style={styles.meta}>
                          Себестоимость{' '}
                          <MoneyText value={itemMargin.lineCost} tone="muted" style={styles.meta} />
                        </Text>
                        <Text style={styles.meta}>
                          Маржа{' '}
                          <MoneyText
                            value={itemMargin.margin}
                            tone={itemMargin.margin < 0 ? 'danger' : 'success'}
                            style={styles.meta}
                          />
                        </Text>
                      </>
                    ) : null}
                  </View>
                  <MoneyText value={item.lineTotal} />
                </View>
              );
            })
          )}

          {/* Доставка — одна строка с суммой, разворот показывает адрес и окно. */}
          {order.fulfillment === 'delivery' ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Доставка ${formatKopecks(order.delivery.cost)}`}
                accessibilityHint={
                  showDelivery
                    ? 'Свернуть адрес и время доставки'
                    : 'Показать адрес и время доставки'
                }
                accessibilityState={{ expanded: showDelivery }}
                onPress={() => setShowDelivery((value) => !value)}
                style={styles.moneyRow}
              >
                <Text style={styles.moneyLabel}>Доставка</Text>
                <View style={styles.moneyValue}>
                  <MoneyText value={order.delivery.cost} />
                  <Text style={styles.chevron} accessible={false}>
                    {showDelivery ? '⌃' : '⌄'}
                  </Text>
                </View>
              </Pressable>
              {showDelivery ? (
                <View style={styles.deliveryDetails}>
                  <Text style={styles.meta}>
                    {order.delivery.addressText ?? 'Адрес не указан'}
                  </Text>
                  {order.delivery.windowFrom !== null && order.delivery.windowTo !== null ? (
                    <Text style={styles.meta}>
                      Окно: {order.delivery.windowFrom}–{order.delivery.windowTo}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </>
          ) : null}

          {/* Скидка — последняя строка состава. */}
          {order.discount > 0 ? (
            <View style={styles.moneyRow}>
              <Text style={styles.moneyLabel}>Скидка</Text>
              <MoneyText value={-order.discount} tone="muted" />
            </View>
          ) : null}
        </View>

        {/* 3. Итого: строка «Оплачено» раскрывает список платежей (EDIT-19 §2, п. 2). */}
        <View style={styles.block}>
          {moneyLines.map((line) =>
            line.label === 'Оплачено' ? (
              <Pressable
                key={line.label}
                accessibilityRole="button"
                accessibilityLabel={`Оплачено ${formatKopecks(line.value)}`}
                accessibilityHint={showPayments ? 'Скрыть платежи' : 'Показать платежи'}
                accessibilityState={{ expanded: showPayments }}
                onPress={() => setShowPayments((value) => !value)}
                style={styles.moneyRow}
              >
                <Text style={styles.moneyLabel}>{line.label}</Text>
                <View style={styles.moneyValue}>
                  <MoneyText value={line.value} tone={line.tone} size="body" />
                  <Text style={styles.chevron} accessible={false}>
                    {showPayments ? '⌃' : '⌄'}
                  </Text>
                </View>
              </Pressable>
            ) : (
              <View key={line.label} style={styles.moneyRow}>
                <Text style={styles.moneyLabel}>{line.label}</Text>
                <MoneyText value={line.value} tone={line.tone} size="body" />
              </View>
            ),
          )}
          {showPayments ? (
            <View style={styles.payments}>
              {order.payments.length === 0 ? (
                <Text style={styles.meta}>Платежей пока нет.</Text>
              ) : (
                order.payments.map((payment) => (
                  <View key={payment.id} style={styles.paymentRow}>
                    <View style={styles.paymentInfo}>
                      <Text style={styles.text}>{METHOD_LABELS[payment.method]}</Text>
                      <Text style={styles.meta}>
                        {formatDateTime(payment.paidAt)}
                        {payment.isPrepayment ? ' · Предоплата' : ''}
                      </Text>
                    </View>
                    <MoneyText value={payment.amount} tone="success" />
                  </View>
                ))
              )}
            </View>
          ) : null}
        </View>

        {/* 4. Повод. */}
        {order.reason !== null && order.reason.trim() !== '' ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Повод</Text>
            <Text style={styles.text}>{order.reason}</Text>
          </View>
        ) : null}

        {/* 5. Заметка. */}
        {order.note !== null && order.note.trim() !== '' ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Заметка</Text>
            <Text style={styles.text}>{order.note}</Text>
          </View>
        ) : null}

        {/*
          6. Напоминания (EDIT-19, визуальный гейт): только переключатель
          «Напомнить о сроке» и, при включённых напоминаниях, поле числа дней.
          Лишние тексты и подсказки убраны.
        */}
        {canConfigureReminders ? (
          <View style={styles.block}>
            <View style={styles.switchRow}>
              <Text style={styles.text}>Напомнить о заказе</Text>
              <Switch
                accessibilityLabel="Напомнить о заказе"
                accessibilityHint="Включает или выключает напоминание о заказе"
                accessibilityRole="switch"
                accessibilityState={{ checked: order.reminderEnabled, busy }}
                disabled={busy}
                value={order.reminderEnabled}
                onValueChange={(next) => onReminderEnabledChange?.(next)}
                trackColor={{
                  false: theme.palette.borderStrong,
                  true: theme.palette.caramelSoft,
                }}
                thumbColor={order.reminderEnabled ? theme.palette.caramel : theme.palette.surface}
              />
            </View>

            {order.reminderEnabled ? (
              <>
                <Field
                  label="За сколько дней до срока"
                  value={daysDraft}
                  onChangeText={setEditedDays}
                  onBlur={commitDays}
                  keyboardType="number-pad"
                  error={reminderError ?? undefined}
                  disabled={busy}
                  placeholder="Например, 1"
                />
                {/*
                  Время напоминания (правка №15, EDIT-20): час, в который придёт
                  уведомление. Маска `ЧЧ:ММ` — из [`TimeField`](../../../ui/TimeField.tsx:1)
                  (общая с «Временем выдачи» мастера). Пустое поле = дефолт домена
                  12:00: подсказка показывается плейсхолдером, а не текстом поля.
                */}
                {onReminderTimeChange !== undefined ? (
                  <TimeField
                    label="Время напоминания"
                    value={reminderTimeDraft}
                    onChangeText={setEditedReminderTime}
                    onBlur={commitReminderTime}
                    disabled={busy}
                    placeholder={defaultReminderTime}
                  />
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}

        {/*
          7–8. Дополнительные затраты заказа и чистая прибыль (EDIT-19 §1, п. 7–8).
          Блок затрат не меняет итог, оплаты и остаток заказа (решения №21, №29):
          это показывает чистая модель orderExpensesModel.
        */}
        {today !== undefined && taxSettings !== undefined ? (
          <OrderExpensesBlock
            orderId={order.id}
            today={today}
            source={{
              costSnapshot: order.costSnapshot,
              totalAmount: order.totalAmount,
              dueDate: order.dueDate,
              payments: order.payments,
              // Тип клиента — из снимка заказа: ставка налога фиксируется при
              // оформлении, а не по текущему признаку клиента (§3.4).
              customerType: order.customerType,
              taxSettings,
              taxInNetProfit,
            }}
          />
        ) : null}

        {/*
          Блок «Маржа по изделиям» СКРЫТ флагом SHOW_ORDER_MARGIN_BLOCK = false
          (EDIT-19 §7, п. 1): не удаляется, модель orderMarginLines() и её тесты
          сохраняются, включение обратно — одна строка.
        */}
        {SHOW_ORDER_MARGIN_BLOCK ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Маржа</Text>
            {marginLines.map((line) => (
              <View key={line.label} style={styles.moneyRow}>
                <Text style={styles.moneyLabel}>{line.label}</Text>
                {line.unit === 'percent' ? (
                  <Text
                    accessibilityLabel={`${line.label}: ${line.value} %`}
                    style={[styles.percentText, percentToneMap[line.tone]]}
                  >
                    {line.value} %
                  </Text>
                ) : (
                  <MoneyText value={line.value} tone={line.tone} size="body" />
                )}
              </View>
            ))}
            <Text style={styles.marginNote}>{MARGIN_NOTE}</Text>
          </View>
        ) : null}
      </Card>

      {/* 9. CTA: «Выдать» / «Добавить оплату» / «Отменить». «Редактировать» — в шапке (EDIT-18). */}
      <View style={styles.actions}>
        {actions.primary !== null ? (
          <Button
            title={orderActionLabel(actions.primary)}
            onPress={() => onStatusPress(actions.primary as OrderStatus)}
            loading={busy}
            fullWidth
          />
        ) : (
          <Text style={styles.meta}>Заказ завершён. Действий по статусу нет.</Text>
        )}

        {actions.canAddPayment ? (
          <Button
            title="Добавить оплату"
            variant="secondary"
            onPress={onAddPayment}
            disabled={busy}
            fullWidth
          />
        ) : null}

        {actions.canCancel ? (
          <Button
            title="Отменить заказ"
            variant="danger"
            onPress={() => onStatusPress('cancelled')}
            disabled={busy}
            fullWidth
          />
        ) : null}
      </View>
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    container: { gap: spacing.md },
    head: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    headInfo: { flex: 1, gap: spacing.xs, minWidth: 0 },
    contacts: { marginTop: spacing.xs },
    client: { fontSize: fontSize.subtitle, fontWeight: '700', color: theme.palette.cocoa900 },
    pressed: { opacity: 0.7 },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    text: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    block: {
      marginTop: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
      gap: spacing.xs,
    },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    itemInfo: { flex: 1, minWidth: 0, gap: 2 },
    moneyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    moneyLabel: { fontSize: fontSize.body, color: theme.palette.cocoa700 },
    moneyValue: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    chevron: { fontSize: fontSize.small, color: theme.palette.textMuted },
    deliveryDetails: { gap: 2, paddingBottom: spacing.xs },
    percentText: { fontSize: fontSize.body, fontWeight: '600' },
    marginNote: { fontSize: fontSize.small, color: theme.palette.textMuted, marginTop: spacing.xs },
    payments: { marginTop: spacing.xs, gap: spacing.xs },
    paymentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    paymentInfo: { flex: 1, minWidth: 0, gap: 2 },
    switchRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    actions: {
      gap: spacing.sm,
      borderRadius: radius.md,
    },
  });

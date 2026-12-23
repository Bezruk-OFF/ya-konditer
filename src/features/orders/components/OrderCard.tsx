import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type TextStyle } from 'react-native';

import type { OrderBalance } from '@/domain/balance';
import { canEditField, orderEditPolicy } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import type { TaxSettings } from '@/domain/tax';
import { OrderExpensesBlock } from '@/features/finance/components/OrderExpensesBlock';
import { formatDateTime, formatLongDate } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import type { Fulfillment, PaymentMethod, Unit } from '@/data/schema';
import type { OrderDetail } from '@/data/repositories/shared';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Field } from '@/ui/Field';
import { MoneyText } from '@/ui/MoneyText';
import { StatusBadge } from '@/ui/StatusBadge';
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
 * Карточка заказа (§6 `plans/STAGE-2-ORDERS.md`).
 *
 * Рисует снимок состава и цен, доставку, историю платежей, остаток и статусные
 * действия. Компонент презентационный: подтверждения и запись принадлежат
 * экрану, действия приходят готовыми (`actions`), а деньги — готовым доменным
 * балансом. Кнопок вне автомата статусов здесь нет: набор считает чистый модуль
 * [`orderCard`](../orderCard.ts:1) по домену переходов.
 */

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
  /** Открывает экран редактирования заказа; без обработчика кнопка не показывается. */
  onEdit?: () => void;
  /** Открывает карточку клиента; без обработчика имя показывается текстом. */
  onOpenClient?: (clientId: string) => void;
  /** Сообщение об ошибке открытия контактной ссылки. */
  onLinkError?: (message: string) => void;
  /**
   * Локальный «сегодня»: без него блок «Затраты заказа» не показывается.
   * Карточка — презентационная, поэтому день приходит от экрана.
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
  /** Ошибка записи per-order настройки; показывается под полем дней. */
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
  onEdit,
  onOpenClient,
  onLinkError,
  today,
  taxSettings,
  taxInNetProfit = true,
  reminder,
  onReminderEnabledChange,
  onReminderDaysChange,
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
  const canOpenClient = order.client !== null && onOpenClient !== undefined;

  // Блок настройки показывается, только если политика домена открывает поле
  // `reminders`: у завершённых заказов оно скрыто, как и у отменённых (правка №6).
  const reminderPolicy = orderEditPolicy(order.status);
  const canConfigureReminders =
    canEditField(reminderPolicy, 'reminders') && onReminderEnabledChange !== undefined;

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

  return (
    <View style={styles.container}>
      <Card>
        <View style={styles.head}>
          <View style={styles.headInfo}>
            {canOpenClient ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Открыть карточку клиента ${clientName}`}
                accessibilityHint="Откроет карточку клиента с контактами и историей заказов"
                hitSlop={hitSlopSize / 4}
                onPress={() => onOpenClient?.(order.clientId)}
                style={({ pressed }) => [styles.clientLink, pressed && styles.pressed]}
              >
                <Text style={styles.client}>
                  {clientName}
                  {order.client?.archived === true ? ' (архив)' : ''}
                </Text>
                <Text style={styles.clientHint}>Открыть клиента ›</Text>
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
          </View>
          <StatusBadge status={order.status} />
        </View>

        {/*
          Блок «Напоминания» (§9.1) превращён в блок настройки per-order
          напоминаний (правка №6): переключатель флага заказа и число дней до
          срока. Состояние читается текстом, а не только цветом. Ручного действия
          «Обновить напоминания» нет (правка №2) — пересборка системная.
        */}
        {reminder !== undefined ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Напоминания</Text>
            <Text style={styles.text}>{reminder.title}</Text>
            <Text style={styles.meta}>{reminder.detail}</Text>

            {canConfigureReminders ? (
              <>
                <View style={styles.switchRow}>
                  <View style={styles.switchTextBlock}>
                    <Text style={styles.text}>Напомнить о сроке</Text>
                    <Text style={styles.meta}>
                      {order.reminderEnabled
                        ? 'Включено для этого заказа.'
                        : 'Напоминание выключено для этого заказа.'}
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="Напомнить о сроке"
                    accessibilityHint="Включает или выключает напоминание о сроке для этого заказа"
                    accessibilityRole="switch"
                    accessibilityState={{ checked: order.reminderEnabled, busy }}
                    disabled={busy}
                    value={order.reminderEnabled}
                    onValueChange={(next) => onReminderEnabledChange?.(next)}
                    trackColor={{
                      false: theme.palette.borderStrong,
                      true: theme.palette.caramelSoft,
                    }}
                    thumbColor={
                      order.reminderEnabled ? theme.palette.caramel : theme.palette.surface
                    }
                  />
                </View>

                {order.reminderEnabled ? (
                  <Field
                    label="За сколько дней до срока"
                    value={daysDraft}
                    onChangeText={setEditedDays}
                    onBlur={commitDays}
                    keyboardType="number-pad"
                    hint="0 — в день выдачи. Число дней до напоминания заранее."
                    error={reminderError ?? undefined}
                    disabled={busy}
                    placeholder="Например, 1"
                  />
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}

        {order.client !== null ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Связь с клиентом</Text>
            <OrderContacts client={order.client} onOpenError={onLinkError} />
          </View>
        ) : null}

        {order.reason !== null && order.reason.trim() !== '' ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Повод</Text>
            <Text style={styles.text}>{order.reason}</Text>
          </View>
        ) : null}

        {order.fulfillment === 'delivery' ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Доставка</Text>
            <Text style={styles.text}>{order.delivery.addressText ?? 'Адрес не указан'}</Text>
            {order.delivery.windowFrom !== null && order.delivery.windowTo !== null ? (
              <Text style={styles.meta}>
                Окно: {order.delivery.windowFrom}–{order.delivery.windowTo}
              </Text>
            ) : null}
            {order.delivery.cost > 0 ? (
              <View style={styles.inlineMoney}>
                <Text style={styles.meta}>Стоимость доставки</Text>
                <MoneyText value={order.delivery.cost} />
              </View>
            ) : null}
          </View>
        ) : null}

        {order.note !== null && order.note.trim() !== '' ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Заметка</Text>
            <Text style={styles.text}>{order.note}</Text>
          </View>
        ) : null}

        <View style={styles.block}>
          <Text style={styles.blockTitle}>Состав</Text>
          {order.items.length === 0 ? (
            <Text style={styles.meta}>Позиции не указаны.</Text>
          ) : (
            order.items.map((item) => {
              // Себестоимость и маржу позиции показываем только когда себестоимость
              // задана: при нуле строка не несёт смысла и только шумит в карточке.
              const itemMargin = item.unitCost > 0 ? itemMarginKopecks(item) : null;
              return (
                <View key={item.id} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.text}>{item.name}</Text>
                    <Text style={styles.meta}>
                      {item.qty} {UNIT_LABELS[item.unit]} ×{' '}
                      <MoneyText value={item.unitPrice} style={styles.meta} />
                    </Text>
                    {itemMargin !== null ? (
                      <Text style={styles.meta}>
                        Себестоимость{' '}
                        <MoneyText value={itemMargin.lineCost} tone="muted" style={styles.meta} /> ·
                        Маржа{' '}
                        <MoneyText
                          value={itemMargin.margin}
                          tone={itemMargin.margin < 0 ? 'danger' : 'success'}
                          style={styles.meta}
                        />
                      </Text>
                    ) : null}
                  </View>
                  <MoneyText value={item.lineTotal} />
                </View>
              );
            })
          )}
        </View>

        <View style={styles.block}>
          {moneyLines.map((line) => (
            <View key={line.label} style={styles.moneyRow}>
              <Text style={styles.moneyLabel}>{line.label}</Text>
              <MoneyText value={line.value} tone={line.tone} size="body" />
            </View>
          ))}
          {order.discount > 0 ? (
            <View style={styles.moneyRow}>
              <Text style={styles.moneyLabel}>Скидка</Text>
              <MoneyText value={-order.discount} tone="muted" />
            </View>
          ) : null}
        </View>

        {/*
          Маржа по изделиям — отдельный блок, не смешивается с итогом заказа и
          доставкой. Доход берётся по позициям (сумма − скидка), поэтому блок
          честно показывает только изделия; доставка, расходы и налог — этап 5.
        */}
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

        {/*
          Затраты заказа — отдельный блок ниже маржи по изделиям. Блок маржи и
          его подпись не трогаем: затраты заказа и налог в маржу не входят
          (решения №21, №29). Итог, оплаты и остаток заказа затратами
          НЕ меняются — это показывает чистая модель orderExpensesModel.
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
      </Card>

      <Card>
        <Text style={styles.blockTitle}>Платежи</Text>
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
      </Card>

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

        {actions.canEdit && onEdit !== undefined ? (
          <Button
            title="Редактировать"
            variant="secondary"
            onPress={onEdit}
            disabled={busy}
            fullWidth
          />
        ) : null}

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
    clientLink: { gap: 2, minHeight: hitSlopSize, justifyContent: 'center' },
    clientHint: { fontSize: fontSize.caption, color: theme.palette.cocoa500, fontWeight: '600' },
    pressed: { opacity: 0.7 },
    head: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    headInfo: { flex: 1, gap: spacing.xs, minWidth: 0 },
    client: { fontSize: fontSize.subtitle, fontWeight: '700', color: theme.palette.cocoa900 },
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
    percentText: { fontSize: fontSize.body, fontWeight: '600' },
    marginNote: { fontSize: fontSize.small, color: theme.palette.textMuted, marginTop: spacing.xs },
    paymentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginTop: spacing.sm,
    },
    paymentInfo: { flex: 1, minWidth: 0, gap: 2 },
    inlineMoney: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    switchRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    switchTextBlock: {
      flexShrink: 1,
    },
    actions: {
      gap: spacing.sm,
      borderRadius: radius.md,
    },
  });

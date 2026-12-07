import { StyleSheet, Text, View } from 'react-native';

import type { OrderBalance } from '@/domain/balance';
import type { OrderStatus } from '@/domain/orderStatus';
import { formatDateTime, formatLongDate } from '@/lib/dates';
import type { Fulfillment, PaymentMethod, Unit } from '@/data/schema';
import type { OrderDetail } from '@/data/repositories/shared';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { StatusBadge } from '@/ui/StatusBadge';
import { fontSize, palette, radius, spacing } from '@/ui/theme';

import { orderActionLabel, orderBalanceLines } from '../orderCard';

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

/** Действия карточки: набор определяется автоматом статусов, не экраном. */
export interface OrderCardActionsView {
    primary: OrderStatus | null;
    canCancel: boolean;
    canAddPayment: boolean;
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
    /** Идёт запись: блокирует действия, чтобы не отправить дважды. */
    busy?: boolean;
};

export function OrderCard({
    order,
    balance,
    actions,
    onStatusPress,
    onAddPayment,
    busy = false,
}: OrderCardProps) {
    const clientName = order.client?.name.trim() === '' || order.client === null ? 'Без имени' : order.client.name;
    const time = order.dueTime === null ? '' : `, ${order.dueTime}`;
    const moneyLines = orderBalanceLines(balance);

    return (
        <View style={styles.container}>
            <Card>
                <View style={styles.head}>
                    <View style={styles.headInfo}>
                        <Text style={styles.client}>
                            {clientName}
                            {order.client?.archived === true ? ' (архив)' : ''}
                        </Text>
                        <Text style={styles.meta}>
                            {formatLongDate(order.dueDate)}
                            {time} · {FULFILLMENT_LABELS[order.fulfillment]}
                        </Text>
                        {order.client?.phone !== null && order.client?.phone !== undefined ? (
                            <Text style={styles.meta}>{order.client.phone}</Text>
                        ) : null}
                    </View>
                    <StatusBadge status={order.status} />
                </View>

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
                        order.items.map((item) => (
                            <View key={item.id} style={styles.itemRow}>
                                <View style={styles.itemInfo}>
                                    <Text style={styles.text}>{item.name}</Text>
                                    <Text style={styles.meta}>
                                        {item.qty} {UNIT_LABELS[item.unit]} ×{' '}
                                        <MoneyText value={item.unitPrice} style={styles.meta} />
                                    </Text>
                                </View>
                                <MoneyText value={item.lineTotal} />
                            </View>
                        ))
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

const styles = StyleSheet.create({
    container: { gap: spacing.md },
    head: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: spacing.md,
    },
    headInfo: { flex: 1, gap: spacing.xs, minWidth: 0 },
    client: { fontSize: fontSize.subtitle, fontWeight: '700', color: palette.cocoa900 },
    meta: { fontSize: fontSize.small, color: palette.textMuted, lineHeight: 20 },
    text: { fontSize: fontSize.body, color: palette.cocoa900 },
    block: {
        marginTop: spacing.lg,
        paddingTop: spacing.md,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: palette.border,
        gap: spacing.xs,
    },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: palette.cocoa700 },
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
    moneyLabel: { fontSize: fontSize.body, color: palette.cocoa700 },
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
    actions: {
        gap: spacing.sm,
        borderRadius: radius.md,
    },
});

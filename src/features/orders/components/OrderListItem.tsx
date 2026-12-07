import { StyleSheet, Text, View } from 'react-native';

import type { OrderBalance } from '@/domain/balance';
import { ORDER_STATUS_LABELS } from '@/domain/orderStatus';
import { formatShortDate } from '@/lib/dates';
import type { OrderSummary } from '@/data/repositories/shared';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, palette, spacing } from '@/ui/theme';

/**
 * Строка списка заказов (§6 `plans/STAGE-2-ORDERS.md`).
 *
 * Показывает клиента, подпись срока с временем, способ получения, статус,
 * сохранённый итог и **готовый** доменный баланс. Баланс приходит уже
 * посчитанным — строка не пересчитывает остаток, поэтому карточка, «Сегодня»
 * и «Заказы» показывают одно и то же число (§7).
 *
 * Компонент презентационный: он не знает ни про роутер, ни про базу. Переход
 * в карточку передаёт экран через `onPress(id)`, когда маршрут доступен.
 */

/** Подписи способа получения. Один источник для строки заказа. */
const FULFILLMENT_LABELS: Record<OrderSummary['fulfillment'], string> = {
    pickup: 'Самовывоз',
    delivery: 'Доставка',
};

export type OrderListItemProps = {
    /** Сводка заказа из общего снимка. */
    order: OrderSummary;
    /** Готовый доменный баланс на текущий день. */
    balance: OrderBalance;
    /** Открывает карточку заказа; отсутствует, пока маршрут недоступен. */
    onPress?: (id: string) => void;
};

export function OrderListItem({ order, balance, onPress }: OrderListItemProps) {
    const time = order.dueTime === null ? '' : `, ${order.dueTime}`;
    const meta = [
        formatShortDate(order.dueDate),
        ORDER_STATUS_LABELS[order.status],
        FULFILLMENT_LABELS[order.fulfillment],
    ].join(' · ');

    return (
        <Card onPress={onPress === undefined ? undefined : () => onPress(order.id)}>
            <View style={styles.row}>
                <View style={styles.info}>
                    <Text style={styles.client} numberOfLines={1}>
                        {order.clientName.trim() === '' ? 'Без имени' : order.clientName}
                        {order.clientArchived ? ' (архив)' : ''}
                    </Text>
                    <Text style={styles.meta} numberOfLines={2}>
                        {meta}
                        {time}
                    </Text>
                </View>

                <View style={styles.money}>
                    <Text style={styles.moneyLabel}>Итого</Text>
                    <MoneyText value={balance.total} />
                    {balance.due > 0 ? (
                        <>
                            <Text style={styles.moneyLabel}>К оплате</Text>
                            <MoneyText value={balance.due} tone="danger" size="title" />
                        </>
                    ) : balance.isOverpaid ? (
                        <>
                            <Text style={styles.moneyLabel}>Переплата</Text>
                            <MoneyText value={balance.overpaid} tone="success" size="title" />
                        </>
                    ) : (
                        <>
                            <Text style={styles.moneyLabel}>Оплачено</Text>
                            <MoneyText value={balance.total} tone="success" size="title" />
                        </>
                    )}
                </View>
            </View>
        </Card>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.md,
    },
    info: {
        flex: 1,
        gap: spacing.xs,
        minWidth: 0,
    },
    client: {
        fontSize: fontSize.body,
        fontWeight: '600',
        color: palette.cocoa900,
    },
    meta: {
        fontSize: fontSize.small,
        color: palette.textMuted,
        lineHeight: 20,
    },
    money: {
        alignItems: 'flex-end',
        gap: spacing.xs,
        maxWidth: '45%',
    },
    moneyLabel: {
        fontSize: fontSize.caption,
        color: palette.textMuted,
    },
});

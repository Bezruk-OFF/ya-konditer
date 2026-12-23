import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { OrderSummary } from '@/data/repositories/shared';
import { ORDER_STATUS_LABELS } from '@/domain/orderStatus';
import { formatLongDate } from '@/lib/dates';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Строка истории заказов клиента (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Нажатие открывает **исходный заказ**. Показываем дату и время срока, статус,
 * способ получения и сохранённый итог; остаток и платежи принадлежат карточке
 * заказа, поэтому дублировать их здесь не нужно. Ни один сохранённый статус
 * не исключает заказ из истории, включая отменённый.
 *
 * Компонент презентационный: он не знает про роутер, переход передаёт экран.
 */

/** Подписи способа получения. Локальны для истории — это не правило данных. */
const FULFILLMENT_LABELS: Record<OrderSummary['fulfillment'], string> = {
  pickup: 'Самовывоз',
  delivery: 'Доставка',
};

export type OrderHistoryRowProps = {
  order: OrderSummary;
  onPress: (id: string) => void;
};

export function OrderHistoryRow({ order, onPress }: OrderHistoryRowProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const time = order.dueTime === null ? '' : `, ${order.dueTime}`;
  const due = `${formatLongDate(order.dueDate)}${time}`;
  const meta = [ORDER_STATUS_LABELS[order.status], FULFILLMENT_LABELS[order.fulfillment]].join(
    ' · ',
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Открыть заказ на ${due}, ${ORDER_STATUS_LABELS[order.status]}`}
      accessibilityHint="Откроет карточку этого заказа"
      hitSlop={hitSlopSize / 4}
      onPress={() => onPress(order.id)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.info}>
        <Text style={styles.text}>{due}</Text>
        <Text style={styles.meta}>{meta}</Text>
      </View>
      <MoneyText value={order.totalAmount} />
    </Pressable>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radius.md,
    },
    pressed: { backgroundColor: theme.palette.surfaceMuted },
    info: { flex: 1, minWidth: 0, gap: 2 },
    text: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted },
  });

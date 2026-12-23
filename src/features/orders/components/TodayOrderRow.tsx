import { StyleSheet, Text, View } from 'react-native';

import type { OrderBalance } from '@/domain/balance';
import { ORDER_STATUS_LABELS } from '@/domain/orderStatus';
import { describeDueDate, formatShortDate } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import type { OrderSummary } from '@/data/repositories/shared';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Строка заказа для экранов «Сегодня» и «Календарь».
 *
 * Показывает то же, что потребует §6 для строки списка: клиента, подпись срока
 * с временем, способ получения, статус, итог и **готовый** баланс. Баланс
 * приходит уже посчитанным доменной функцией — строка не пересчитывает остаток,
 * поэтому карточка, «Сегодня» и «Заказы» показывают одно и то же число.
 *
 * Компонент презентационный: он не знает про роутер и базу. Переход в карточку
 * передаёт экран, когда этот маршрут доступен.
 */

/** Подписи способа получения. Один источник для строки заказа. */
const FULFILLMENT_LABELS: Record<OrderSummary['fulfillment'], string> = {
  pickup: 'Самовывоз',
  delivery: 'Доставка',
};

export type TodayOrderRowProps = {
  /** Сводка заказа из общего снимка. */
  order: OrderSummary;
  /** Готовый доменный баланс на текущий день. */
  balance: OrderBalance;
  /** Локальный сегодняшний день для подписи срока. */
  today: DateOnly;
  context?: 'today' | 'calendar';
  onPress?: (id: string) => void;
};

export function TodayOrderRow({
  order,
  balance,
  today,
  context = 'today',
  onPress,
}: TodayOrderRowProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const inCalendar = context === 'calendar';
  const due = inCalendar ? formatShortDate(order.dueDate) : describeDueDate(order.dueDate, today);
  const time = order.dueTime === null ? '' : `, ${order.dueTime}`;
  const meta = [
    ORDER_STATUS_LABELS[order.status],
    FULFILLMENT_LABELS[order.fulfillment],
    `${due}${time}`,
  ].join(' · ');

  return (
    <Card onPress={onPress === undefined ? undefined : () => onPress(order.id)}>
      <View style={[styles.row, inCalendar && styles.calendarRow]}>
        <View style={[styles.info, inCalendar && styles.calendarInfo]}>
          <Text style={styles.client} numberOfLines={inCalendar ? undefined : 1}>
            {order.clientName.trim() === '' ? 'Без имени' : order.clientName}
            {order.clientArchived ? ' (архив)' : ''}
          </Text>
          <Text style={styles.meta} numberOfLines={inCalendar ? undefined : 2}>
            {meta}
          </Text>
        </View>

        <View style={[styles.money, inCalendar && styles.calendarMoney]}>
          {inCalendar && (balance.due > 0 || balance.isOverpaid) ? (
            <>
              <Text style={styles.moneyLabel}>Итого</Text>
              <MoneyText value={balance.total} />
            </>
          ) : null}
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

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    calendarRow: {
      flexDirection: 'column',
      alignItems: 'stretch',
    },
    info: {
      flex: 1,
      gap: spacing.xs,
      minWidth: 0,
    },
    calendarInfo: {
      flex: 0,
    },
    client: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    meta: {
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
    money: {
      alignItems: 'flex-end',
      gap: spacing.xs,
      maxWidth: '45%',
    },
    calendarMoney: {
      maxWidth: '100%',
      alignItems: 'flex-start',
    },
    moneyLabel: {
      fontSize: fontSize.caption,
      color: theme.palette.textMuted,
    },
  });

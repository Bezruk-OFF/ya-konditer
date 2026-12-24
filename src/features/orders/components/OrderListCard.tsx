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
 * Единая карточка заказа для экранов «Сегодня», «Календарь» и «Заказы»
 * (правка №9, `plans/EDIT-14-ORDER-LIST-CARD.md`).
 *
 * Раньше строку заказа рисовали две почти одинаковые карточки — канон «Заказов»
 * (`OrderListItem`) и вариант «Сегодня»/«Календаря» (`TodayOrderRow`), — и любое
 * изменение приходилось повторять в двух-трёх местах. Теперь разметка живёт
 * здесь: канон — карточка экрана «Заказы», остальные экраны приводятся к ней,
 * а не наоборот. Прежние компоненты удалены (§3.2 `plans/EDIT-14-ORDER-LIST-CARD.md`).
 *
 * Что видно всегда: имя клиента, строка метаданных `срок · статус · способ`
 * и полная сумма «Итого» вместе с состоянием оплаты («К оплате» / «Оплачено» /
 * «Переплата»). «Итого» показывается во всех контекстах — это требование правки
 * («на „Сегодня“ добавить полную сумму»).
 *
 * Деньги **не пересчитываются**: карточка рисует готовый доменный баланс
 * ([`calculateOrderBalance()`](../../../domain/balance.ts:90)). Второй формулы
 * остатка нет — карточка, «Сегодня» и «Заказы» показывают одно и то же число.
 *
 * Компонент презентационный: он не знает ни про роутер, ни про базу. Переход
 * в карточку заказа передаёт экран через `onPress(id)`; без обработчика карточка
 * не кликабельна.
 */

/**
 * Где показывается строка. Единственное различие контекстов — подпись срока:
 * на «Сегодня» она человеческая («Сегодня»/«Просрочено»), на «Заказах»
 * и «Календаре» — короткая календарная дата.
 *
 * ПЕРЕСМОТР (визуальный гейт, Правило 8). Изначально «Календарь» рендерил
 * карточку колонкой (деньги снизу во всю ширину). Заказчик попросил привести
 * «Календарь» к канону «Заказов»: информация слева, «Итого» и состояние оплаты
 * — отдельной колонкой справа. Раскладка теперь одна для всех контекстов.
 */
export type OrderListCardContext = 'orders' | 'today' | 'calendar';

/** Подписи способа получения. Один источник для строки заказа. */
const FULFILLMENT_LABELS: Record<OrderSummary['fulfillment'], string> = {
  pickup: 'Самовывоз',
  delivery: 'Доставка',
};

export type OrderListCardProps = {
  /** Сводка заказа из общего снимка (деньги не пересчитываются). */
  order: OrderSummary;
  /** Готовый доменный баланс на текущий день. */
  balance: OrderBalance;
  /** Контекст: влияет только на подпись срока (`'today'` — «Сегодня»/«Просрочено»). */
  context: OrderListCardContext;
  /** Локальный «сегодня»: нужен только для контекста `'today'`. */
  today?: DateOnly;
  /** Открывает карточку заказа; без обработчика карточка не кликабельна. */
  onPress?: (id: string) => void;
};

export function OrderListCard({ order, balance, context, today, onPress }: OrderListCardProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  // Подпись срока: на «Сегодня» — человеческая («Сегодня»/«Просрочено»),
  // на «Заказах»/«Календаре» — короткая календарная дата. Модуль дат уже
  // покрыт тестами, поэтому второй источник формулировок здесь не заводим.
  const due =
    context === 'today'
      ? describeDueDate(order.dueDate, today)
      : formatShortDate(order.dueDate);
  const time = order.dueTime === null ? '' : `, ${order.dueTime}`;
  // Порядок сегментов — как в каноне «Заказов»: `срок · статус · способ`.
  const meta = [
    `${due}${time}`,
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
          </Text>
        </View>

        <View style={styles.money}>
          {/* В области денег числа дублируются текстом лейблов: цвет — не единственный
              носитель смысла, а «Итого» читается одинаково во всех контекстах. */}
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

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    /**
     * Раскладка одна для всех контекстов (пересмотр визуального гейта):
     * информация слева, «Итого» и состояние оплаты — отдельной колонкой справа.
     */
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
    moneyLabel: {
      fontSize: fontSize.caption,
      color: theme.palette.textMuted,
    },
  });

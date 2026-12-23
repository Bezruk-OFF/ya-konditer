import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import type { ClientRow } from '../clientsList';
import { ordersCountLabel } from '../clientsList';
import { ClientStatusBadge } from './ClientStatusBadge';

/**
 * Строка списка клиентов (§2 `plans/STAGE-3-CLIENTS.md`).
 *
 * Показывает имя, производный статус, предпочтительный телефон, число
 * неотменённых заказов и **сумму их сохранённых итогов**. Это «Сумма заказов»,
 * а не полученные платежи: сумма приходит готовым агрегатом репозитория, строка
 * её не пересчитывает.
 *
 * Компонент презентационный: он не знает ни про роутер, ни про базу. Переход в
 * карточку передаёт экран через `onPress(id)`, когда маршрут доступен.
 */

export type ClientListItemProps = {
  client: ClientRow;
  /** Открывает карточку клиента; отсутствует, пока маршрут недоступен. */
  onPress?: (id: string) => void;
};

export function ClientListItem({ client, onPress }: ClientListItemProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Card onPress={onPress === undefined ? undefined : () => onPress(client.id)}>
      <View style={styles.row}>
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>
            {client.name.trim() === '' ? 'Без имени' : client.name}
          </Text>
          <ClientStatusBadge status={client.status} archived={client.archived} />
          {client.phone !== null && client.phone.trim() !== '' ? (
            <Text style={styles.phone} numberOfLines={1}>
              {client.phone}
            </Text>
          ) : null}
        </View>

        <View style={styles.money}>
          <Text style={styles.moneyLabel}>{ordersCountLabel(client.orderCount)}</Text>
          <MoneyText value={client.ordersAmount} />
        </View>
      </View>
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    info: { flex: 1, gap: spacing.xs, minWidth: 0 },
    name: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    phone: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    money: { alignItems: 'flex-end', gap: spacing.xs, maxWidth: '45%' },
    moneyLabel: { fontSize: fontSize.caption, color: theme.palette.textMuted },
  });

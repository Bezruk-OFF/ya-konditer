import { StyleSheet, Text, View } from 'react-native';

import type { ClientAddressView } from '@/data/repositories/addresses';
import type { ClientDetail } from '@/data/repositories/clients';
import type { OrderSummary } from '@/data/repositories/shared';
import { clientStatus, referenceDueDate } from '@/domain/clientStatus';
import { formatShortDate } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ADDRESS_LABEL_TITLES } from '../addressLabels';
import { isClientBadgeVisible } from '../clientBadge';
import { statusOrdersOf } from '../clientsList';
import { ClientStatusBadge } from './ClientStatusBadge';
import { ContactLinks } from './ContactLinks';
import { OrderHistoryRow } from './OrderHistoryRow';
import { SignificantDateList } from './SignificantDateList';

/**
 * Карточка клиента (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Показывает контакты как ссылки, производный статус, значимые даты с ближайшим
 * вхождением, адреса и историю заказов. История идёт **от позднего срока выдачи
 * к раннему** (порядок задаёт стор) и открывает исходный заказ: ни один
 * сохранённый статус не исключает заказ из истории, включая отменённые.
 *
 * Компонент презентационный: подтверждения и запись принадлежат экрану.
 */

export type ClientCardProps = {
  detail: ClientDetail;
  /** Адреса клиента; пустой список — «адресов нет». */
  addresses: readonly ClientAddressView[];
  /** Все заказы клиента (включая отменённые). */
  orders: readonly OrderSummary[];
  /** Местная сегодняшняя дата: вход производного статуса и вхождений. */
  today: DateOnly;
  /** Открывает форму редактирования (там же правятся даты и напоминания). */
  onEdit: () => void;
  /** Открывает исходный заказ из истории. */
  onOpenOrder: (id: string) => void;
  /** Создаёт заказ для этого клиента. */
  onCreateOrder: () => void;
  /** Архивирует клиента; экран отвечает за подтверждение. */
  onArchive: () => void;
  /** Сообщение об ошибке открытия ссылки. */
  onOpenError?: (message: string) => void;
  busy?: boolean;
};

export function ClientCard({
  detail,
  addresses,
  orders,
  today,
  onEdit,
  onOpenOrder,
  onCreateOrder,
  onArchive,
  onOpenError,
  busy = false,
}: ClientCardProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  // Статус считается из истории: выданные заказы учитываются, отменённые — нет.
  const statusOrders = statusOrdersOf(orders);
  const status = clientStatus(statusOrders, today);
  const reference = referenceDueDate(statusOrders);

  return (
    <View style={styles.container}>
      <Card>
        <Text style={styles.name}>{detail.name.trim() === '' ? 'Без имени' : detail.name}</Text>
        {isClientBadgeVisible(status, detail.archived) ? (
          <View style={styles.badgeRow}>
            <ClientStatusBadge status={status} archived={detail.archived} />
          </View>
        ) : null}
        <Text style={styles.meta}>
          {detail.customerType === 'legal' ? 'Юрлицо' : 'Физлицо'}
          {reference !== null ? ` · Последний заказ: ${formatShortDate(reference)}` : ''}
        </Text>
        {detail.archived ? (
          <Text style={styles.warning}>
            Клиент в архиве: новые заказы недоступны, история сохраняется.
          </Text>
        ) : null}

        <View style={styles.actions}>
          {!detail.archived ? (
            <Button title="Новый заказ" variant="secondary" onPress={onCreateOrder} />
          ) : null}
          <Button title="Редактировать" variant="secondary" onPress={onEdit} disabled={busy} />
        </View>
      </Card>

      <Card>
        <Text style={styles.blockTitle}>Контакты</Text>
        <ContactLinks phones={detail.phones} socials={detail.socials} onOpenError={onOpenError} />
      </Card>

      <SignificantDateList dates={detail.significantDates} today={today} onManage={onEdit} />

      <Card>
        <Text style={styles.blockTitle}>Адреса</Text>
        {addresses.length === 0 ? (
          <Text style={styles.meta}>
            Адресов пока нет. Добавьте адрес, чтобы он подставлялся в новые заказы.
          </Text>
        ) : (
          addresses.map((address) => (
            <View key={address.id} style={styles.addressRow}>
              <Text style={styles.text}>
                {ADDRESS_LABEL_TITLES[address.label]}
                {address.isDefault ? ' · основной' : ''}
              </Text>
              <Text style={styles.meta}>{address.address}</Text>
              {address.entrance !== null || address.floor !== null || address.intercom !== null ? (
                <Text style={styles.meta}>
                  {[
                    address.entrance !== null ? `подъезд ${address.entrance}` : null,
                    address.floor !== null ? `этаж ${address.floor}` : null,
                    address.intercom !== null ? `код ${address.intercom}` : null,
                  ]
                    .filter((part): part is string => part !== null)
                    .join(' · ')}
                </Text>
              ) : null}
              {address.comment !== null && address.comment.trim() !== '' ? (
                <Text style={styles.meta}>{address.comment}</Text>
              ) : null}
            </View>
          ))
        )}
        <View style={styles.addressActions}>
          <Button
            title={addresses.length === 0 ? 'Добавить адрес' : 'Изменить адреса'}
            variant="secondary"
            onPress={onEdit}
            disabled={busy}
          />
        </View>
      </Card>

      <Card>
        <Text style={styles.blockTitle}>История заказов</Text>
        {orders.length === 0 ? (
          <Text style={styles.meta}>
            Заказов пока нет. Создайте первый — он появится здесь и обновит статус клиента.
          </Text>
        ) : (
          orders.map((order) => (
            <OrderHistoryRow key={order.id} order={order} onPress={onOpenOrder} />
          ))
        )}
      </Card>

      {detail.note !== null && detail.note.trim() !== '' ? (
        <Card muted>
          <Text style={styles.blockTitle}>Заметка</Text>
          <Text style={styles.text}>{detail.note}</Text>
        </Card>
      ) : null}

      {!detail.archived ? (
        <Button
          title="Убрать клиента в архив"
          variant="danger"
          onPress={onArchive}
          disabled={busy}
          fullWidth
        />
      ) : null}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    container: { gap: spacing.md },
    name: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    badgeRow: { marginTop: spacing.sm },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    warning: {
      marginTop: spacing.sm,
      fontSize: fontSize.small,
      color: theme.palette.warning,
      lineHeight: 20,
    },
    text: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    actions: { marginTop: spacing.md, gap: spacing.sm },
    addressRow: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
      gap: spacing.xs,
    },
    addressActions: { marginTop: spacing.md },
  });

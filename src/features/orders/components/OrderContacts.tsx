import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { OrderClientView } from '@/data/repositories/shared';
import { phoneHref, socialHref } from '@/features/clients/clientDetail';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Контакты клиента в карточке заказа (§3–§4 `plans/STAGE-3-CLIENTS.md`).
 *
 * Телефон открывается через `tel:`, соцсети — только если ссылка начинается
 * с `http`/`https`; иначе строка показывается текстом. Правила ссылок не
 * дублируются: их задаёт [`phoneHref`](../../clients/clientDetail.ts:1) и
 * [`socialHref`](../../clients/clientDetail.ts:1) — те же, что в карточке
 * клиента. Компонент презентационный и без данных: он рисует уже прочитанные
 * контакты заказа, не заходя в кэш клиента.
 */

export type OrderContactsProps = {
  client: OrderClientView;
  /** Сообщение об ошибке открытия ссылки; экран решает, как его подать. */
  onOpenError?: (message: string) => void;
};

/** Открывает ссылку, превращая неудачу в понятное сообщение. */
async function openLink(href: string, onOpenError?: (message: string) => void): Promise<void> {
  try {
    // На web `canOpenURL` для `tel:` часто возвращает `false` без причины,
    // поэтому проверку делаем только на нативных платформах.
    if (Platform.OS !== 'web') {
      const supported = await Linking.canOpenURL(href);
      if (!supported) {
        onOpenError?.('Не удалось открыть: на устройстве нет подходящего приложения.');
        return;
      }
    }
    await Linking.openURL(href);
  } catch {
    onOpenError?.('Не удалось открыть ссылку. Данные не изменены.');
  }
}

export function OrderContacts({ client, onOpenError }: OrderContactsProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const phones = client.phones.length > 0 ? client.phones : [];
  const hasAny = phones.length > 0 || client.socials.length > 0;

  if (!hasAny) {
    return (
      <Text style={styles.empty}>Контактов пока нет. Их можно добавить в карточке клиента.</Text>
    );
  }

  return (
    <View style={styles.list}>
      {phones.map((phone) => {
        const href = phoneHref(phone.phone);
        return (
          <Pressable
            key={phone.id}
            accessibilityRole="link"
            accessibilityLabel={
              phone.isPreferred
                ? `Позвонить, основной номер ${phone.phone}`
                : `Позвонить по номеру ${phone.phone}`
            }
            accessibilityHint="Откроет приложение для звонка"
            hitSlop={hitSlopSize / 4}
            disabled={href === null}
            onPress={() => {
              if (href !== null) void openLink(href, onOpenError);
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={styles.icon} accessible={false}>
              ☎
            </Text>
            {/* Номер — всегда одной строкой целиком: без обрезки и без переноса. */}
            <Text style={styles.value} numberOfLines={1}>
              {phone.phone}
            </Text>
            {phone.isPreferred ? <Text style={styles.badge}>Основной</Text> : null}
          </Pressable>
        );
      })}

      {client.socials.map((social) => {
        const href = socialHref(social);
        const title = social.platform.trim() === '' ? (social.url ?? 'Контакт') : social.platform;

        if (href === null) {
          return (
            <View key={social.id} style={styles.row}>
              <Text style={styles.icon} accessible={false}>
                #
              </Text>
              <Text style={styles.value} numberOfLines={1}>
                {title}
              </Text>
            </View>
          );
        }

        return (
          <Pressable
            key={social.id}
            accessibilityRole="link"
            accessibilityLabel={`Открыть ${title}`}
            accessibilityHint="Откроет ссылку в браузере"
            hitSlop={hitSlopSize / 4}
            onPress={() => void openLink(href, onOpenError)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={styles.icon} accessible={false}>
              ↗
            </Text>
            <Text style={styles.link} numberOfLines={1}>
              {title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    // Компактный список: строки плотнее (EDIT-19 гейт), зона нажатия — `hitSlop`.
    list: { gap: 2 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 32,
      borderRadius: radius.md,
    },
    pressed: { opacity: 0.7 },
    icon: { fontSize: fontSize.body, color: theme.palette.caramel },
    // Без `flexShrink`: номер не сжимается и не переносится, показывается целиком.
    value: { fontSize: fontSize.body, color: theme.palette.cocoa900, flexShrink: 0 },
    link: {
      flexShrink: 1,
      fontSize: fontSize.body,
      color: theme.palette.cocoa500,
      fontWeight: '600',
    },
    badge: {
      fontSize: fontSize.caption,
      color: theme.palette.success,
      backgroundColor: theme.palette.successSoft,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    empty: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
  });

import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ClientPhoneView, ClientSocialView } from '@/data/repositories/clients';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { phoneHref, socialHref } from '../clientDetail';

/**
 * Контакты клиента как кликабельные ссылки (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Телефоны открываются через `tel:` — предпочтительный помечен значком
 * «Основной». Соцсети открываются только если ссылка начинается с `http`/`https`;
 * иначе строка показывается как текст и не становится ссылкой — правило из §3
 * живёт в [`socialHref`](../clientDetail.ts:1).
 *
 * Ошибка открытия не меняет данные: показываем подсказку «не удалось открыть»,
 * чтобы кондитер понимал, что случилось, и мог позвонить вручную.
 */

export type ContactLinksProps = {
  phones: readonly ClientPhoneView[];
  socials: readonly ClientSocialView[];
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
    onOpenError?.('Не удалось открыть ссылку. Данные клиента не изменены.');
  }
}

export function ContactLinks({ phones, socials, onOpenError }: ContactLinksProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const hasPhones = phones.length > 0;
  const hasSocials = socials.length > 0;

  if (!hasPhones && !hasSocials) {
    return (
      <Text style={styles.empty}>
        Контактов пока нет. Добавьте телефон или ссылку в форме редактирования.
      </Text>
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
            <Text style={styles.value} numberOfLines={1}>
              {phone.phone}
            </Text>
            {phone.isPreferred ? <Text style={styles.badge}>Основной</Text> : null}
          </Pressable>
        );
      })}

      {socials.map((social) => {
        const href = socialHref(social);
        const title = social.platform.trim() === '' ? (social.url ?? 'Контакт') : social.platform;

        if (href === null) {
          return (
            <View key={social.id} style={styles.row}>
              <Text style={styles.icon} accessible={false}>
                #
              </Text>
              <View style={styles.textBlock}>
                <Text style={styles.value} numberOfLines={1}>
                  {title}
                </Text>
                {social.platform.trim() !== '' && social.url !== null ? (
                  <Text style={styles.muted} numberOfLines={1}>
                    {social.url}
                  </Text>
                ) : null}
              </View>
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
            <View style={styles.textBlock}>
              <Text style={styles.link} numberOfLines={1}>
                {title}
              </Text>
              {social.platform.trim() !== '' && social.url !== null ? (
                <Text style={styles.muted} numberOfLines={1}>
                  {social.url}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    list: { gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: hitSlopSize,
      paddingVertical: spacing.xs,
      borderRadius: radius.md,
    },
    pressed: { opacity: 0.7 },
    icon: { fontSize: fontSize.body, color: theme.palette.caramel },
    textBlock: { flex: 1, minWidth: 0 },
    value: { flexShrink: 1, fontSize: fontSize.body, color: theme.palette.cocoa900 },
    link: {
      flexShrink: 1,
      fontSize: fontSize.body,
      color: theme.palette.cocoa500,
      fontWeight: '600',
    },
    muted: { fontSize: fontSize.caption, color: theme.palette.textMuted },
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

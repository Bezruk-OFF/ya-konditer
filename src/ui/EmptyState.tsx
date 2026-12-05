import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/Button';
import { fontSize, palette, spacing } from '@/ui/theme';

/**
 * Пустое состояние списка.
 *
 * Правило приложения: пользователь никогда не видит пустой экран без
 * объяснения. Каждый пустой список говорит, что здесь появится, и даёт
 * кнопку, чтобы это случилось. Иначе новый кондитер открывает раздел,
 * видит белый лист и закрывает приложение.
 */

export type EmptyStateProps = {
  title: string;
  description: string;
  actionTitle?: string;
  onAction?: () => void;
};

export function EmptyState({ title, description, actionTitle, onAction }: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>

      {actionTitle !== undefined && onAction !== undefined ? (
        <Button title={actionTitle} onPress={onAction} style={styles.action} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  title: {
    fontSize: fontSize.subtitle,
    fontWeight: '600',
    color: palette.cocoa900,
    textAlign: 'center',
  },
  description: {
    marginTop: spacing.sm,
    fontSize: fontSize.body,
    lineHeight: 22,
    color: palette.textMuted,
    textAlign: 'center',
  },
  action: {
    marginTop: spacing.lg,
  },
});

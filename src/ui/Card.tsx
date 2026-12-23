import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { radius, spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

/**
 * Карточка — основной контейнер приложения.
 *
 * Почти вся информация в «Я кондитер» живёт в карточках: заказ, клиент,
 * изделие, строка финансовой сводки. Единый контейнер держит отступы
 * и границы предсказуемыми, чтобы экраны не расползались по мере роста.
 */

export type CardProps = {
  children: ReactNode;
  /** Карточка может быть нажимаемой — тогда поведение явное, с состоянием нажатия. */
  onPress?: () => void;
  style?: ViewStyle;
  /** Приглушённый фон для второстепенных блоков: подсказок и итогов. */
  muted?: boolean;
};

export function Card({ children, onPress, style, muted = false }: CardProps) {
  const styles = useThemedStyles(createStyles);
  const cardStyle = [styles.base, muted && styles.muted, style];

  if (onPress === undefined) {
    return <View style={cardStyle}>{children}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [cardStyle, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    base: {
      backgroundColor: theme.palette.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.palette.border,
      padding: spacing.lg,
    },
    muted: {
      backgroundColor: theme.palette.surfaceMuted,
      borderColor: 'transparent',
    },
    pressed: {
      backgroundColor: theme.palette.surfaceMuted,
    },
  });

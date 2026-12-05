import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { palette, radius, spacing } from '@/ui/theme';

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

const styles = StyleSheet.create({
  base: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.lg,
  },
  muted: {
    backgroundColor: palette.surfaceMuted,
    borderColor: 'transparent',
  },
  pressed: {
    backgroundColor: palette.surfaceMuted,
  },
});

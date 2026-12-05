import { ActivityIndicator, Pressable, StyleSheet, Text, type ViewStyle } from 'react-native';

import { fontSize, hitSlopSize, palette, radius, spacing } from '@/ui/theme';

/**
 * Кнопка приложения.
 *
 * Рассчитана на кондитера, у которого часто заняты руки: высота не меньше
 * зоны комфортного нажатия, заметное изменение состояния при касании
 * и явная блокировка во время сохранения, чтобы не создать заказ дважды.
 */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Показывает индикатор и блокирует нажатия: используется при сохранении. */
  loading?: boolean;
  fullWidth?: boolean;
  style?: ViewStyle;
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  fullWidth = false,
  style,
}: ButtonProps) {
  const isInactive = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isInactive, busy: loading }}
      accessibilityLabel={title}
      disabled={isInactive}
      onPress={onPress}
      hitSlop={hitSlopSize / 4}
      style={({ pressed }) => [
        styles.base,
        variantStyles[variant],
        fullWidth && styles.fullWidth,
        pressed && !isInactive && styles.pressed,
        isInactive && styles.inactive,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? palette.surface : palette.cocoa500} />
      ) : (
        <Text style={[styles.label, labelStyles[variant]]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: hitSlopSize,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  pressed: {
    opacity: 0.75,
  },
  inactive: {
    opacity: 0.45,
  },
  label: {
    fontSize: fontSize.body,
    fontWeight: '600',
  },
});

const variantStyles: Record<ButtonVariant, ViewStyle> = {
  primary: { backgroundColor: palette.cocoa500, borderColor: palette.cocoa500 },
  secondary: { backgroundColor: palette.surface, borderColor: palette.borderStrong },
  ghost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  danger: { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
};

const labelStyles = StyleSheet.create({
  primary: { color: palette.surface },
  secondary: { color: palette.cocoa700 },
  ghost: { color: palette.cocoa500 },
  danger: { color: palette.danger },
});

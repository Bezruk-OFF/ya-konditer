import { ActivityIndicator, Pressable, StyleSheet, Text, type ViewStyle } from 'react-native';

import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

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
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const variantStyles = useThemedStyles(createVariantStyles);
  const labelStyles = useThemedStyles(createLabelStyles);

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
        <ActivityIndicator
          color={variant === 'primary' ? theme.palette.surface : theme.palette.cocoa500}
        />
      ) : (
        <Text style={[styles.label, labelStyles[variant]]}>{title}</Text>
      )}
    </Pressable>
  );
}

/**
 * Стили-фабрика (этап D, EDIT-8 §5.2). Прежде объект вычислялся на уровне
 * модуля с «замороженной» светлой палитрой; теперь цвета берутся из
 * runtime-темы, а результат кэшируется [`useThemedStyles`](useThemedStyles.ts:1).
 */
const createStyles = (theme: ThemeValue) => {
  void theme;
  return StyleSheet.create({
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
};

const createVariantStyles = (theme: ThemeValue): Record<ButtonVariant, ViewStyle> => ({
  primary: { backgroundColor: theme.palette.cocoa500, borderColor: theme.palette.cocoa500 },
  secondary: { backgroundColor: theme.palette.surface, borderColor: theme.palette.borderStrong },
  ghost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  danger: { backgroundColor: theme.palette.dangerSoft, borderColor: theme.palette.danger },
});

const createLabelStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    primary: { color: theme.palette.surface },
    secondary: { color: theme.palette.cocoa700 },
    ghost: { color: theme.palette.cocoa500 },
    danger: { color: theme.palette.danger },
  });

import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Компактная кнопка-переключатель для редакторов формы клиента.
 *
 * Отличается от [`Button`](../../../../ui/Button.tsx) ролью: это не основное
 * действие экрана, а переключение строки внутри формы («сделать основным»,
 * «удалить», «добавить»). Поэтому размер по зоне нажатия сохраняется, а
 * визуальный вес меньше: границы вместо плотной заливки.
 */

export type ChoiceButtonProps = {
  label: string;
  onPress: () => void;
  /** Выделенное состояние — например, «Основной» у выбранного телефона. */
  selected?: boolean;
  tone?: 'default' | 'danger';
  accessibilityLabel?: string;
};

export function ChoiceButton({
  label,
  onPress,
  selected = false,
  tone = 'default',
  accessibilityLabel,
}: ChoiceButtonProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={hitSlopSize / 4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        selected && styles.selected,
        tone === 'danger' && styles.danger,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.label,
          selected && styles.selectedLabel,
          tone === 'danger' && styles.dangerLabel,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    base: {
      minHeight: hitSlopSize,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
    },
    selected: { backgroundColor: theme.palette.caramelSoft, borderColor: theme.palette.caramel },
    danger: { borderColor: theme.palette.danger, backgroundColor: theme.palette.dangerSoft },
    pressed: { opacity: 0.75 },
    label: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    selectedLabel: { color: theme.palette.cocoa900 },
    dangerLabel: { color: theme.palette.danger },
  });

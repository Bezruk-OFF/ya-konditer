import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSize, hitSlopSize, palette, radius, spacing } from '@/ui/theme';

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

const styles = StyleSheet.create({
  base: {
    minHeight: hitSlopSize,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
  },
  selected: { backgroundColor: palette.caramelSoft, borderColor: palette.caramel },
  danger: { borderColor: palette.danger, backgroundColor: palette.dangerSoft },
  pressed: { opacity: 0.75 },
  label: { fontSize: fontSize.small, fontWeight: '600', color: palette.cocoa700 },
  selectedLabel: { color: palette.cocoa900 },
  dangerLabel: { color: palette.danger },
});

import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSize, hitSlopSize, palette, radius, spacing } from './theme';

/**
 * Компактный переключатель-«чип» для наборов фильтров.
 *
 * Отличается от [`Button`](Button.tsx) ролью: это не основное действие экрана,
 * а выбор одного из нескольких вариантов (статус списка, категория, порядок).
 * Размер зоны нажатия сохраняется общим — 44 точки, — а визуальный вес меньше:
 * заливка вместо плотной кнопки, чтобы ряд фильтров не спорил с содержимым.
 *
 * Компонент презентационный: он сообщает о нажатии и о том, выбран ли вариант,
 * а что именно значит «выбрано» — дело экрана.
 */

export type ChipProps = {
  label: string;
  onPress: () => void;
  /** Выбранный вариант: заливка карамели и жирный текст. */
  selected?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

export function Chip({
  label,
  onPress,
  selected = false,
  accessibilityLabel,
  accessibilityHint,
}: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      hitSlop={hitSlopSize / 4}
      onPress={onPress}
      style={({ pressed }) => [styles.base, selected && styles.selected, pressed && styles.pressed]}
    >
      <Text numberOfLines={1} style={[styles.label, selected && styles.selectedLabel]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: hitSlopSize,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
  },
  selected: {
    backgroundColor: palette.caramelSoft,
    borderColor: palette.caramel,
  },
  pressed: {
    opacity: 0.75,
  },
  label: {
    fontSize: fontSize.small,
    fontWeight: '600',
    color: palette.cocoa700,
  },
  selectedLabel: {
    color: palette.cocoa900,
  },
});

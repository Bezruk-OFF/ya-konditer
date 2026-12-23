import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSize, hitSlopSize, radius, spacing } from './theme';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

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
  const styles = useThemedStyles(createStyles);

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

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    base: {
      minHeight: hitSlopSize,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
    },
    selected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.caramel,
    },
    pressed: {
      opacity: 0.75,
    },
    label: {
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
    selectedLabel: {
      color: theme.palette.cocoa900,
    },
  });

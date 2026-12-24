import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { fontSize, radius, spacing } from './theme';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

/**
 * Компактное выпадающее меню-список для панелей фильтров.
 *
 * Отличается от [`Sheet`](Sheet.tsx) способом показа: это **не** модальное окно
 * снизу, а маленький вертикальный список, который «выпадает» под своим
 * элементом и рисуется поверх остальных блоков, не расширяя вёрстку. Так панель
 * фильтров остаётся в одну строку, а варианты видны без перехода на весь экран.
 *
 * Список живёт в прозрачной модалке: подложка ловит тап мимо и закрывает меню,
 * а сам список спозиционирован по координатам экрана, измеренным у триггера
 * (`measureInWindow`), поэтому он не «уезжает» ни от вставок, ни от прокрутки
 * родителя. Подложка не попадает в обход экранного диктора (`accessible={false}`),
 * а фокус ограничен модалкой (`accessibilityViewIsModal`).
 *
 * Компонент презентационный: он сообщает о выборе и о том, что пункт выбран,
 * а что значит «выбрано» — дело экрана.
 */

export type MenuOption = {
  value: string;
  label: string;
};

/** Координаты триггера в системе экрана (как их вернул `measureInWindow`). */
export type MenuAnchor = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type MenuProps = {
  visible: boolean;
  /** Заголовок для экранного диктора: сам список визуального заголовка не имеет. */
  title: string;
  options: readonly MenuOption[];
  isSelected: (value: string) => boolean;
  onSelect: (value: string) => void;
  onClose: () => void;
  anchor: MenuAnchor | null;
  /** Минимальная ширина меню: короткие подписи не должны сжиматься в «щель». */
  minWidth?: number;
};

export function Menu({
  visible,
  title,
  options,
  isSelected,
  onSelect,
  onClose,
  anchor,
  minWidth = 176,
}: MenuProps) {
  const styles = useThemedStyles(createStyles);
  const { width: windowWidth } = useWindowDimensions();

  if (!visible || anchor === null) return null;

  // Ширина — по кнопке-якорю, но не уже минимума и не шире экрана с полями.
  const maxWidth = Math.max(minWidth, windowWidth - spacing.lg * 2);
  const menuWidth = Math.min(Math.max(anchor.width, minWidth), maxWidth);
  const left = Math.min(Math.max(anchor.x, spacing.lg), windowWidth - menuWidth - spacing.lg);
  const top = anchor.y + anchor.height + spacing.xs;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          tabIndex={-1}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          accessibilityLabel={title}
          accessibilityViewIsModal
          style={[styles.menu, { top, left, width: menuWidth }]}
        >
          <ScrollView
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {options.map((option) => {
              const selected = isSelected(option.value);
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.label}
                  onPress={() => onSelect(option.value)}
                  style={({ pressed }) => [
                    styles.option,
                    selected && styles.optionSelected,
                    pressed && styles.optionPressed,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.optionLabel, selected && styles.optionLabelSelected]}
                  >
                    {option.label}
                  </Text>
                  {selected ? (
                    <Text accessibilityElementsHidden style={styles.mark}>
                      ✓
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    /** Прозрачная подложка: меню не затемняет экран, но ловит тап мимо. */
    overlay: { flex: 1, backgroundColor: 'transparent' },
    menu: {
      position: 'absolute',
      maxHeight: 320,
      paddingVertical: spacing.xs,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
      // Тень отделяет список от карточек заказов (на Android zIndex не рисует тень).
      elevation: 8,
    },
    scroll: { maxHeight: 300 },
    option: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: radius.sm,
    },
    optionSelected: { backgroundColor: theme.palette.caramelSoft },
    optionPressed: { opacity: 0.75 },
    optionLabel: { flexShrink: 1, fontSize: fontSize.body, color: theme.palette.cocoa900 },
    optionLabelSelected: { fontWeight: '600' },
    mark: { fontSize: fontSize.body, color: theme.palette.cocoa700 },
  });

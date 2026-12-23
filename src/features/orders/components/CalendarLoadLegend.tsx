/**
 * Легенда загрузки календаря (правка №2 EDIT-7, §8 — развилка R1).
 *
 * Развилка не фиксируется этим кодом: выбор между вариантом 1 (легенда живёт
 * на экране настроек календаря) и вариантом 2 (легенда компактно остаётся под
 * сеткой) делается по визуальному сравнению на телефоне в Expo Go, а не
 * заранее. Чтобы переключение не требовало переделки данных и навигации,
 * легенда вынесена в отдельный презентационный компонент:
 *
 * - [`CalendarMonth`](CalendarMonth.tsx) получает пропс `showLoadLegend` и
 *   рисует легенду под сеткой только при `true` (вариант 2);
 * - экран [`calendar-settings`](../../../app/calendar-settings.tsx) использует
 *   тот же компонент в полном виде (вариант 1).
 *
 * Ни один из рендеров не удаляется до решения (§8.3): структура одна, меняется
 * лишь место вызова. Метки и цвета объявлены здесь и экспортируются, чтобы
 * примеры-ячейки в настройках и подписи загрузки в сетке брали ровно те же
 * токены, а не вторую копию значений.
 */

import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { CALENDAR_LOAD_LABELS, type CalendarLoadCategory } from '@/features/orders/calendar';
import { fontSize, palette, radius, spacing } from '@/ui/theme';

/** Символьные метки категорий загрузки: компактнее слов в узкой ячейке. */
export const LOAD_MARKS: Record<CalendarLoadCategory, string> = {
  empty: '○',
  available: '•',
  full: '◆',
  overloaded: '!',
};

/** Мягкие фоновые тона категорий загрузки. Не пересекаются с выходными. */
export const LOAD_COLORS: Record<CalendarLoadCategory, string> = {
  empty: palette.surfaceMuted,
  available: palette.successSoft,
  full: palette.warningSoft,
  overloaded: palette.dangerSoft,
};

/**
 * ТОЧКА РАЗВИЛКИ R1 (§8 `plans/EDIT-7-CALENDAR-SETTINGS.md`) — НЕ фиксируется.
 *
 * `true` — вариант 2: легенда компактно живёт под сеткой календаря, в
 * настройках остаётся только подсказка со ссылкой на неё.
 * `false` — вариант 1: легенда целиком на экране «Настройки календаря»,
 * с сетки убирается и подпись, и легенда.
 *
 * Обе ветки рендера сохранены: переключение — одно значение, без переделки
 * данных и навигации. Решение принимается по визуальному сравнению в Expo Go
 * (критерии §8.3), а не заранее.
 */
export const LOAD_LEGEND_ON_CALENDAR = true;

export type CalendarLoadLegendVariant = 'full' | 'compact';

export interface CalendarLoadLegendProps {
  /**
   * `full` — вариант 1 в настройках календаря: расшифровка метки словами.
   * `compact` — вариант 2 под сеткой: только метка и короткая подпись, чтобы
   * нижняя часть карточки календаря оставалась компактной.
   */
  variant?: CalendarLoadLegendVariant;
  style?: ViewStyle;
}

/** Цветной образец метки загрузки — общий для легенды и примеров в настройках. */
export function CalendarLoadSwatch({ category }: { category: CalendarLoadCategory }) {
  return (
    <View style={[styles.swatch, { backgroundColor: LOAD_COLORS[category] }]}>
      <Text style={styles.mark} accessible={false} aria-hidden importantForAccessibility="no">
        {LOAD_MARKS[category]}
      </Text>
    </View>
  );
}

/**
 * Читаемая расшифровка категорий загрузки. Порядок — как в `CALENDAR_LOAD_LABELS`,
 * а не как удобно этому компоненту: порядок принадлежит домену календаря.
 */
export function CalendarLoadLegend({ variant = 'compact', style }: CalendarLoadLegendProps) {
  const categories = Object.keys(CALENDAR_LOAD_LABELS) as CalendarLoadCategory[];

  return (
    <View
      style={[styles.legend, variant === 'full' && styles.legendFull, style]}
      accessibilityRole="summary"
    >
      {categories.map((category) => (
        <View key={category} style={styles.item}>
          <CalendarLoadSwatch category={category} />
          <Text style={[styles.text, variant === 'full' && styles.textFull]}>
            {variant === 'full'
              ? `${LOAD_MARKS[category]} — ${CALENDAR_LOAD_LABELS[category]}`
              : CALENDAR_LOAD_LABELS[category]}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  legendFull: { gap: spacing.lg },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  text: { color: palette.cocoa700, fontSize: fontSize.small, flexShrink: 1 },
  textFull: { color: palette.cocoa900, fontSize: fontSize.body },
  swatch: {
    minWidth: spacing.lg,
    minHeight: spacing.lg,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.borderStrong,
  },
  mark: { color: palette.cocoa700, fontSize: fontSize.caption },
});

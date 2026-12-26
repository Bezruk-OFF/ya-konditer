/**
 * Выбор месяца и года (правка №38, EDIT-38 §2 п. 4 / §3.3).
 *
 * Общий презентационный блок: сетка месяцев (по образцу
 * [`WheelDatePicker`](../../../ui/WheelDatePicker.tsx:1)) + ряд выбора года.
 * Его переиспользуют лист «Финансы» ([`FinancePeriodSheet`](../../finance/components/FinancePeriodSheet.tsx:1))
 * и календарь «Заказов» ([`PeriodPickerSheet`](PeriodPickerSheet.tsx:1)).
 *
 * Отличия от [`WheelDatePicker`](../../../ui/WheelDatePicker.tsx:1):
 * - год ОГРАНИЧЕН переданным списком `years` (годы статистики), а не фиксированным
 *   диапазоном «текущий −5 … +2»;
 * - подпись выбранного — ТОЛЬКО «Месяц Год» (без «→ дата» и без стрелки): точная
 *   дата в контексте выбора месяца/года не нужна (§2 п. 4).
 *
 * Черновик месяца/года — локальное состояние; компонент пересоздаётся по `key`
 * при открытии (приём `WheelDatePicker`). В режиме `showMonths = false`
 * (подвид «Год» листа «Финансы») показывается только ряд годов: клик по году
 * сразу подтверждает выбор месяцем январь.
 */

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MONTH_NAMES } from '@/ui/WheelDatePicker';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

export type MonthYearPickerProps = {
  /** Черновой месяц, 1…12. */
  month: number;
  /** Черновой год (например, 2026). */
  year: number;
  /** Доступные годы (годы статистики), строки `YYYY`, в порядке показа. */
  years: readonly string[];
  /** Показывать ли сетку месяцев. `false` — только выбор года (подвид «Год»). */
  showMonths?: boolean;
  /** Подтверждение выбора: месяц (1…12) и год. */
  onSelect: (month: number, year: number) => void;
};

/** Подпись выбранного месяца и года: «Декабрь 2026» либо «2026» без сетки месяцев. */
function summaryLabel(month: number, year: number, showMonths: boolean): string {
  if (!showMonths) return String(year);
  return `${MONTH_NAMES[month - 1] ?? ''} ${year}`.trim();
}

export function MonthYearPicker({
  month: monthProp,
  year: yearProp,
  years,
  showMonths = true,
  onSelect,
}: MonthYearPickerProps) {
  const styles = useThemedStyles(createStyles);
  const [month, setMonth] = useState(monthProp);
  const [year, setYear] = useState(yearProp);

  const pickYear = (value: number) => {
    // Без сетки месяцев год подтверждает выбор сразу (подвид «Год»): месяц — январь.
    if (!showMonths) {
      onSelect(1, value);
      return;
    }
    setYear(value);
  };

  return (
    <View style={styles.container}>
      <View>
        <Text accessibilityRole="header" style={styles.sectionLabel}>
          Год
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="adjustable"
          accessibilityLabel="Лента выбора года"
          contentContainerStyle={styles.yearRow}
        >
          {years.map((option) => {
            const value = Number(option);
            const selected = year === value;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${option} год`}
                hitSlop={hitSlopSize / 4}
                onPress={() => pickYear(value)}
                style={({ pressed }) => [
                  styles.yearChip,
                  selected && styles.chipSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.yearChipText, selected && styles.chipTextSelected]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {showMonths ? (
        <View>
          <Text accessibilityRole="header" style={styles.sectionLabel}>
            Месяц
          </Text>
          <View style={styles.monthsGrid}>
            {MONTH_NAMES.map((name, index) => {
              const option = index + 1;
              const selected = option === month;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={name}
                  hitSlop={hitSlopSize / 4}
                  onPress={() => {
                    setMonth(option);
                    onSelect(option, year);
                  }}
                  style={({ pressed }) => [
                    styles.monthChip,
                    selected && styles.chipSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.monthChipText, selected && styles.chipTextSelected]}
                  >
                    {name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <Text accessibilityLiveRegion="polite" style={styles.summary}>
        {summaryLabel(month, year, showMonths)}
      </Text>
    </View>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](../../../ui/useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    container: { gap: spacing.lg },
    sectionLabel: {
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa700,
      marginBottom: spacing.sm,
    },
    yearRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
      paddingRight: spacing.lg,
    },
    yearChip: {
      minWidth: 72,
      minHeight: hitSlopSize,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      borderRadius: radius.pill,
      backgroundColor: theme.palette.surface,
    },
    yearChipText: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa700 },
    monthsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    monthChip: {
      flexGrow: 1,
      flexBasis: '28%',
      minHeight: hitSlopSize,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      borderRadius: radius.md,
      backgroundColor: theme.palette.surface,
    },
    monthChipText: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa700 },
    chipSelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.cocoa500,
      borderWidth: 2,
    },
    chipTextSelected: { color: theme.palette.cocoa900, fontWeight: '700' },
    pressed: { opacity: 0.7 },
    summary: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
  });

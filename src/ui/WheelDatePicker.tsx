import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  applyMonthYear,
  buildCalendarYearRange,
  dateOnlyToWheelParts,
  wheelToday,
} from '@/features/orders/calendar';
import { formatLongDate } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { fontSize, hitSlopSize, radius, spacing } from './theme';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

/**
 * Названия месяцев в именительном падеже — для отдельного выбора месяца.
 * В подписях дат («9 марта») используется родительный падеж из модуля дат;
 * здесь же месяц стоит сам по себе, поэтому именительный уместнее.
 *
 * Экспортируется (`EDIT-38` §2 п. 4): сетку месяцев переиспользует общий
 * [`MonthYearPicker`](../features/orders/components/MonthYearPicker.tsx:1) —
 * второй список названий месяцев не заводится.
 */
export const MONTH_NAMES = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
] as const;

export interface WheelDatePickerProps {
  visible: boolean;
  value: DateOnly;
  onConfirm: (date: DateOnly) => void;
  onCancel: () => void;
  title?: string;
}

/**
 * Пикер выбора месяца и года (вариант B).
 *
 * Выбираются ТОЛЬКО месяц и год: день сохраняется тот, что был в `value` на
 * момент открытия, и лишь ограничивается последним днём целевого месяца
 * (учитывается високосный февраль: 29 → 28 при смене на невисокосный год).
 * Год выбирается лентой чипов фиксированного диапазона «текущий −5 … +2» —
 * без виртуализации и без ввода произвольного года. Выбор дня, «колёса» и
 * произвольный ввод года отсутствуют по решению этапа.
 *
 * Компонент отвечает только за временное состояние листа; сохранение —
 * за вызывающей формой. Черновик инициализируется из `value` при каждом
 * открытии: внутренний компонент пересоздаётся по ключу `value`.
 */
export function WheelDatePicker({
  visible,
  value,
  onConfirm,
  onCancel,
  title = 'Месяц и год',
}: WheelDatePickerProps) {
  if (!visible) {
    return null;
  }

  return (
    <WheelDatePickerInner
      key={value}
      value={value}
      onConfirm={onConfirm}
      onCancel={onCancel}
      title={title}
    />
  );
}

function WheelDatePickerInner({
  value,
  onConfirm,
  onCancel,
  title,
}: {
  value: DateOnly;
  onConfirm: (date: DateOnly) => void;
  onCancel: () => void;
  title: string;
}) {
  const styles = useThemedStyles(createStyles);
  const parts = dateOnlyToWheelParts(value);
  // Год ленты чипов отсчитывается от местного текущего года. `today()`
  // обёрнут в `wheelToday()`, поэтому здесь нет собственного `new Date()`.
  const currentYear = Number(wheelToday().slice(0, 4));
  const yearOptions = useMemo(() => buildCalendarYearRange(currentYear), [currentYear]);

  const [month, setMonth] = useState(parts?.month ?? 1);
  const [year, setYear] = useState(parts?.year ?? currentYear);

  // Предпросмотр итоговой даты: показывает, что день сохраняется, а месяц и
  // год меняются. Для некорректного `value` (пустая строка) остаётся только
  // подпись выбора без даты.
  const preview = useMemo(() => applyMonthYear(value, month, year), [value, month, year]);

  const handleConfirm = useCallback(() => {
    const next = applyMonthYear(value, month, year);
    if (next === '') {
      onCancel();
      return;
    }
    onConfirm(next);
  }, [month, onCancel, onConfirm, value, year]);

  const handleToday = useCallback(() => {
    const todayValue = wheelToday();
    const todayParts = dateOnlyToWheelParts(todayValue);
    if (todayParts !== null) {
      setMonth(todayParts.month);
      setYear(todayParts.year);
      return;
    }
    onConfirm(todayValue);
  }, [onConfirm]);

  const monthSummary = `${MONTH_NAMES[month - 1] ?? ''} ${year}`.trim();
  const previewLabel =
    preview === '' ? monthSummary : `${monthSummary} → ${formatLongDate(preview)}`;

  return (
    <Sheet
      visible
      title={title}
      onClose={onCancel}
      footer={
        <View style={styles.footerContainer}>
          <View style={styles.actionButtons}>
            <Button
              title="Сегодня"
              variant="ghost"
              onPress={handleToday}
              style={styles.actionButton}
            />
            <Button
              title="Отмена"
              variant="secondary"
              onPress={onCancel}
              style={styles.actionButton}
            />
            <Button
              title="Готово"
              variant="primary"
              onPress={handleConfirm}
              style={styles.actionButton}
            />
          </View>
        </View>
      }
    >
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
            {yearOptions.map((option) => {
              const selected = option === year;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${option} год`}
                  onPress={() => setYear(option)}
                  hitSlop={hitSlopSize / 4}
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
                  onPress={() => setMonth(option)}
                  hitSlop={hitSlopSize / 4}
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

        <Text accessibilityLiveRegion="polite" style={styles.summary}>
          {previewLabel}
        </Text>
      </View>
    </Sheet>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    container: {
      gap: spacing.lg,
    },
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
    yearChipText: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
    monthsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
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
    monthChipText: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
    chipSelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.cocoa500,
      borderWidth: 2,
    },
    chipTextSelected: {
      color: theme.palette.cocoa900,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.7,
    },
    summary: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    footerContainer: {
      gap: spacing.sm,
    },
    actionButtons: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    actionButton: {
      flex: 1,
    },
  });

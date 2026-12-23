import { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatDateDots, formatLongDate, isDateOnly, type DateOnly } from '@/lib/dates';
import { fontSize, hitSlopSize, radius, spacing } from './theme';
import { useTheme } from './ThemeProvider';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

export type DatePickerProps = {
  label: string;
  value: DateOnly | null;
  onChange: (date: DateOnly) => void;
  minDate?: DateOnly;
  maxDate?: DateOnly;
  disabled?: boolean;
  error?: string;
  /** Формат подписи: словесная дата (по умолчанию) или «дд.мм.гггг». */
  format?: 'long' | 'dots';
  /** Короткая подпись слева от поля (например, «с» или «по»). */
  inlineLabel?: string;
  /** Скрыть подпись над полем: подпись выводится слева или только для доступности. */
  labelHidden?: boolean;
};

/** Browser calendar/input; the native picker is isolated in DatePicker.native. */
export function DatePicker({
  label,
  value,
  onChange,
  minDate,
  maxDate,
  disabled,
  error,
  format = 'long',
  inlineLabel,
  labelHidden,
}: DatePickerProps) {
  const id = useId();
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const display = value ? (format === 'dots' ? formatDateDots(value) : formatLongDate(value)) : '';
  // Под полем показываем только выбранную дату: подсказка-заглушка не нужна.
  const hint = error ?? display;

  return (
    <View style={styles.field}>
      {labelHidden ? null : (
        <Text nativeID={`${id}-label`} style={styles.label}>
          {label}
        </Text>
      )}
      <View style={styles.row}>
        {inlineLabel ? (
          <Text nativeID={`${id}-inline`} style={styles.inlineLabel}>
            {inlineLabel}
          </Text>
        ) : null}
        <input
          id={id}
          type="date"
          aria-label={label}
          aria-labelledby={labelHidden ? `${id}-inline` : `${id}-label`}
          value={value ?? ''}
          min={minDate}
          max={maxDate}
          disabled={disabled}
          aria-invalid={!!error}
          aria-describedby={`${id}-detail`}
          onChange={(event) => {
            const date = event.currentTarget.value;
            if (isDateOnly(date) && (!minDate || date >= minDate) && (!maxDate || date <= maxDate))
              onChange(date);
          }}
          style={{
            boxSizing: 'border-box',
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 0,
            width: 'auto',
            minHeight: hitSlopSize,
            minWidth: 0,
            color: theme.palette.cocoa900,
            background: theme.palette.surface,
            fontFamily: 'inherit',
            fontSize: fontSize.body,
            padding: spacing.sm,
            borderRadius: radius.md,
            border: `1px solid ${error ? theme.palette.danger : theme.palette.borderStrong}`,
          }}
        />
      </View>
      {hint ? (
        <Text
          nativeID={`${id}-detail`}
          accessibilityRole={error ? 'alert' : undefined}
          style={error ? styles.error : styles.hint}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    field: { gap: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    label: { color: theme.palette.cocoa900, fontSize: fontSize.small, fontWeight: '600' },
    inlineLabel: { color: theme.palette.cocoa700, fontSize: fontSize.body },
    hint: { color: theme.palette.cocoa700, fontSize: fontSize.small },
    error: { color: theme.palette.danger, fontSize: fontSize.small },
  });

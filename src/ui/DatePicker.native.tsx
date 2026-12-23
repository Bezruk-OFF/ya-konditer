import NativeDatePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatDateDots, formatLongDate, parseDateOnly, toDateOnly } from '@/lib/dates';
import { Button } from './Button';
import type { DatePickerProps } from './DatePicker';
import { Sheet, SheetTriggerContext } from './Sheet';
import { fontSize, hitSlopSize, radius, spacing } from './theme';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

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
  const [pending, setPending] = useState<Date | null>(null);
  const styles = useThemedStyles(createStyles);
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const minimumDate = minDate ? (parseDateOnly(minDate) ?? undefined) : undefined;
  const maximumDate = maxDate ? (parseDateOnly(maxDate) ?? undefined) : undefined;
  const display = value
    ? format === 'dots'
      ? formatDateDots(value)
      : formatLongDate(value)
    : 'Выбрать дату';

  const open = () => {
    Keyboard.dismiss();
    const candidate = (value && parseDateOnly(value)) || new Date();
    const date =
      minimumDate && candidate < minimumDate
        ? minimumDate
        : maximumDate && candidate > maximumDate
          ? maximumDate
          : candidate;
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        mode: 'date',
        value: date,
        minimumDate,
        maximumDate,
        onValueChange: (_event, selected) => onChange(toDateOnly(selected)),
      });
    } else {
      setPending(date);
    }
  };

  return (
    <View style={styles.field}>
      {labelHidden ? null : <Text style={styles.label}>{label}</Text>}
      <View style={styles.row}>
        {inlineLabel ? <Text style={styles.inlineLabel}>{inlineLabel}</Text> : null}
        <Pressable
          ref={trigger}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${display}`}
          accessibilityHint={error}
          accessibilityState={{ disabled: !!disabled }}
          disabled={disabled}
          onPress={open}
          style={[styles.control, error && styles.invalid]}
        >
          <Text style={styles.value}>{display}</Text>
        </Pressable>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {Platform.OS === 'ios' ? (
        <SheetTriggerContext.Provider value={trigger}>
          <Sheet
            visible={pending !== null}
            title={label}
            onClose={() => setPending(null)}
            footer={
              <Button
                title="Выбрать дату"
                onPress={() => {
                  if (pending) onChange(toDateOnly(pending));
                  setPending(null);
                }}
              />
            }
          >
            {pending ? (
              <NativeDatePicker
                mode="date"
                display="spinner"
                value={pending}
                minimumDate={minimumDate}
                maximumDate={maximumDate}
                onValueChange={(_event, date) => setPending(date)}
              />
            ) : null}
          </Sheet>
        </SheetTriggerContext.Provider>
      ) : null}
    </View>
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    field: { gap: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    label: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    inlineLabel: { color: theme.palette.cocoa700, fontSize: fontSize.body },
    control: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
      minWidth: 0,
      minHeight: hitSlopSize,
      justifyContent: 'center',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    value: { color: theme.palette.cocoa900, fontSize: fontSize.body },
    invalid: { borderColor: theme.palette.danger },
    error: { color: theme.palette.danger, fontSize: fontSize.small },
  });

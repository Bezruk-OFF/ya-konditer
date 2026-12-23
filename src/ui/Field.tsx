import { forwardRef, useId, type ComponentRef } from 'react';
import { Platform, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { fontSize, hitSlopSize, radius, spacing } from './theme';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

export type FieldProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: () => void;
  hint?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
  multiline?: boolean;
};

export const Field = forwardRef<ComponentRef<typeof TextInput>, FieldProps>(function Field(
  { label, hint, error, required, disabled, multiline, ...input },
  ref,
) {
  const id = useId();
  const styles = useThemedStyles(createStyles);
  const labelText = required ? `${label} (обязательно)` : label;
  const description = error ?? hint;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? ' *' : ''}
      </Text>
      <TextInput
        {...input}
        ref={ref}
        accessibilityLabel={labelText}
        accessibilityHint={description}
        aria-describedby={Platform.OS === 'web' && description ? id : undefined}
        aria-invalid={error ? true : undefined}
        editable={!disabled}
        multiline={multiline}
        placeholderTextColor={styles.input.color}
        style={[styles.input, multiline && styles.multiline, error && styles.invalid]}
      />
      {description ? (
        <Text
          nativeID={id}
          accessibilityRole={error ? 'alert' : undefined}
          style={error ? styles.error : styles.hint}
        >
          {description}
        </Text>
      ) : null}
    </View>
  );
});

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    field: { gap: spacing.xs },
    label: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    input: {
      minHeight: hitSlopSize,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
      color: theme.palette.cocoa900,
      fontSize: fontSize.body,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    multiline: { minHeight: hitSlopSize + spacing.xxl, textAlignVertical: 'top' },
    invalid: { borderColor: theme.palette.danger },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
    hint: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
  });

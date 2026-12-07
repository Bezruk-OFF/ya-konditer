import { forwardRef, useId, type ComponentRef } from 'react';
import { Platform, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { fontSize, hitSlopSize, palette, radius, spacing } from './theme';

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
        placeholderTextColor={palette.textMuted}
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

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  label: { fontSize: fontSize.small, fontWeight: '600', color: palette.cocoa900 },
  input: {
    minHeight: hitSlopSize,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
    color: palette.cocoa900,
    fontSize: fontSize.body,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  multiline: { minHeight: hitSlopSize + spacing.xxl, textAlignVertical: 'top' },
  invalid: { borderColor: palette.danger },
  error: { fontSize: fontSize.small, color: palette.danger },
  hint: { fontSize: fontSize.small, color: palette.cocoa700 },
});

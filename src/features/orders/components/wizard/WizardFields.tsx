import { Controller, useFormContext, type FieldPathByValue } from 'react-hook-form';
import { Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import type { ComponentRef, ReactNode, Ref } from 'react';

import { Card } from '@/ui/Card';
import { Field, type FieldProps } from '@/ui/Field';
import { MoneyText } from '@/ui/MoneyText';
import { TimeField } from '@/ui/TimeField';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';
import { editDraftAddressText, type OrderDraft } from '../../orderWizard';

export function DraftField({
  name,
  ...props
}: Omit<FieldProps, 'value' | 'onChangeText' | 'onBlur'> & {
  name: FieldPathByValue<OrderDraft, string>;
}) {
  const { control } = useFormContext<OrderDraft>();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field {...props} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} />
      )}
    />
  );
}

/** Поле времени с маской: двоеточие подставляется автоматически. */
export function DraftTimeField({
  name,
  ...props
}: Omit<FieldProps, 'value' | 'onChangeText' | 'onBlur'> & {
  name: FieldPathByValue<OrderDraft, string>;
}) {
  const { control } = useFormContext<OrderDraft>();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <TimeField
          {...props}
          value={field.value}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
        />
      )}
    />
  );
}

/**
 * Поле текста адреса доставки.
 *
 * Отдельно от [`DraftField`](#), потому что ручная правка отвязывает заказ от
 * записи в адресной книге: ссылка `delivery.addressId` снимается, а снимком
 * остаётся введённый текст (решение №9). Иначе в заказе оказался бы чужой
 * (устаревший) адрес книги при изменённом тексте.
 */
export function DraftAddressField({
  label,
  disabled,
  error,
  hint,
}: {
  label: string;
  disabled?: boolean;
  error?: string;
  hint?: string;
}) {
  const { control, getValues, setValue } = useFormContext<OrderDraft>();
  return (
    <Controller
      control={control}
      name="delivery.addressText"
      render={({ field }) => (
        <Field
          label={label}
          required
          disabled={disabled}
          error={error}
          hint={hint}
          placeholder="Улица, дом, квартира"
          value={field.value}
          onChangeText={(text) => {
            const next = editDraftAddressText(getValues(), text);
            setValue('delivery.addressId', next.delivery.addressId, { shouldDirty: true });
            field.onChange(text);
          }}
          onBlur={field.onBlur}
        />
      )}
    />
  );
}

export function WizardSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Card>
      <View style={styles.stack}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {description ? <Text style={styles.hint}>{description}</Text> : null}
        {children}
      </View>
    </Card>
  );
}

export function WizardError({ message }: { message?: string | null }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return message ? (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
      {message}
    </Text>
  ) : null;
}

export function WizardHint({ children }: { children: ReactNode }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return <Text style={styles.hint}>{children}</Text>;
}

/**
 * Акцентное сообщение мастера (EDIT-21 §3.3): важная, но не блокирующая
 * подсказка — фон `warningSoft` с текстом `warning`. Используется для
 * предупреждения о выходном дне; сохранение заказа не блокируется.
 */
export function WizardNotice({ children }: { children: ReactNode }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.notice}>
      <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
        {children}
      </Text>
    </View>
  );
}

export function LabeledChoices<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
  disabled,
  error,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  error?: string;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choices}>
        {options.map((option) => (
          <Choice
            key={option}
            label={labels[option]}
            selected={option === value}
            disabled={disabled}
            onPress={() => onChange(option)}
            radio
          />
        ))}
      </View>
      <WizardError message={error} />
    </View>
  );
}

export function Choice({
  label,
  secondary,
  disabled,
  selected,
  onPress,
  triggerRef,
  radio,
  fullWidth,
}: {
  label: string;
  secondary?: string;
  disabled?: boolean;
  selected?: boolean;
  onPress: () => void;
  triggerRef?: Ref<ComponentRef<typeof Pressable>>;
  radio?: boolean;
  fullWidth?: boolean;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      ref={triggerRef}
      accessibilityRole={radio ? 'radio' : 'button'}
      accessibilityLabel={[label, secondary].filter(Boolean).join(', ')}
      accessibilityState={radio ? { checked: !!selected, disabled } : { selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        fullWidth && styles.fullWidth,
        selected && styles.selected,
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Text style={styles.label}>
        {selected ? '✓ ' : ''}
        {label}
      </Text>
      {secondary ? <Text style={styles.hint}>{secondary}</Text> : null}
    </Pressable>
  );
}

export function AmountRow({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: number | null;
  emphasis?: boolean;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const style: TextStyle = emphasis ? styles.amountStrong : styles.amount;
  return (
    <View style={styles.amountRow}>
      <Text style={style}>{label}</Text>
      {value === null ? (
        <Text accessibilityLabel="Сумма пока не рассчитана" style={style}>
          —
        </Text>
      ) : (
        <MoneyText value={value} style={style} />
      )}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    stack: { gap: spacing.md },
    title: { color: theme.palette.cocoa900, fontWeight: '700', fontSize: fontSize.subtitle },
    label: { color: theme.palette.cocoa900, fontWeight: '600', fontSize: fontSize.small },
    hint: { color: theme.palette.cocoa700, fontSize: fontSize.small },
    error: { color: theme.palette.danger, fontSize: fontSize.small },
    // EDIT-21 §3.3: акцентная подсказка о выходном дне (не блокирует сохранение).
    notice: {
      backgroundColor: theme.palette.warningSoft,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    noticeText: { color: theme.palette.warning, fontSize: fontSize.small, fontWeight: '600' },
    group: { gap: spacing.sm },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    choice: {
      minHeight: hitSlopSize,
      minWidth: hitSlopSize,
      maxWidth: '100%',
      justifyContent: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: theme.palette.surface,
      borderColor: theme.palette.borderStrong,
      borderWidth: 1,
      borderRadius: radius.md,
    },
    fullWidth: { alignSelf: 'stretch' },
    selected: { backgroundColor: theme.palette.caramelSoft, borderColor: theme.palette.caramel },
    dimmed: { opacity: 0.68 },
    amountRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    amount: { color: theme.palette.cocoa700, fontSize: fontSize.body },
    amountStrong: { color: theme.palette.cocoa900, fontSize: fontSize.subtitle, fontWeight: '700' },
  });

import { forwardRef, type ComponentRef } from 'react';
import { TextInput } from 'react-native';

import { formatTimeInput } from '@/lib/time';
import { Field, type FieldProps } from './Field';

/**
 * Поле времени `ЧЧ:ММ` с маской ввода.
 *
 * Двоеточие подставляется само, кондитер набирает только цифры: «0930»
 * превращается в «09:30». Клавиатура числовая — лишних символов нет.
 */
export const TimeField = forwardRef<ComponentRef<typeof TextInput>, FieldProps>(function TimeField(
  { onChangeText, ...props },
  ref,
) {
  return (
    <Field
      {...props}
      ref={ref}
      keyboardType="number-pad"
      onChangeText={(text) => onChangeText(formatTimeInput(text))}
    />
  );
});

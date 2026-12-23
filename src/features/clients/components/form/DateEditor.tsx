import { StyleSheet, Switch, Text, View } from 'react-native';

import type { ClientSignificantDateView } from '@/data/repositories/clients';
import { DatePicker } from '@/ui/DatePicker';
import { Field } from '@/ui/Field';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { DATE_REPEAT_LABELS, occurrenceLabel } from '../../clientDetail';
import type { DateDraft } from '../../clientDraft';
import { ChoiceButton } from './ChoiceButton';

/**
 * Редактор значимых дат (§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Название — **свободный текст** с подсказками из сохранённых вариантов
 * (решения №7–№8): встроенного перечня типов нет, а кнопка подсказки лишь
 * подставляет ранее введённое значение. Для ежегодной даты повторяются день и
 * месяц (29 февраля отмечается 28-го — правило домена).
 *
 * Напоминание: переключатель «нужно ли напоминание» и за сколько дней показать.
 * Разрешение ОС запрашивается в контексте первого включения — кнопка
 * «Включить напоминание» ведёт к запросу, а отказ **не мешает** сохранить дату.
 */

export type DateEditorProps = {
  rows: readonly DateDraft[];
  /** Подсказки названий из сохранённых вариантов; порядок — по частоте. */
  suggestions: readonly { id: string; text: string }[];
  /** Сегодняшний день — вход подписи ближайшего вхождения и запрета прошлого. */
  today: string;
  /** Существующие записи карточки: нужны для подписи ближайшего вхождения. */
  savedById: ReadonlyMap<string, ClientSignificantDateView>;
  errorAt: (index: number, field: 'title' | 'date' | 'days') => string | undefined;
  onChange: (key: string, patch: Partial<DateDraft>) => void;
  onRemove: (key: string) => void;
  onAdd: () => void;
  /** Включение напоминания: экран запрашивает разрешение, если нужно. */
  onEnableReminder: (key: string) => void;
  /** Отключение напоминания: уведомление будет снято при сохранении. */
  onDisableReminder: (key: string) => void;
};

export function DateEditor({
  rows,
  suggestions,
  today,
  savedById,
  errorAt,
  onChange,
  onRemove,
  onAdd,
  onEnableReminder,
  onDisableReminder,
}: DateEditorProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Значимые даты</Text>
      <Text style={styles.hint}>
        День рождения, годовщина или другой повод. Название пишите как удобно — приложение запомнит
        варианты и предложит их позже.
      </Text>

      {rows.length === 0 ? <Text style={styles.empty}>Значимых дат пока нет.</Text> : null}

      {rows.map((row, index) => {
        const saved = row.id === null ? undefined : savedById.get(row.id);
        const occurrence =
          saved === undefined ? null : occurrenceLabel(saved.date, saved.isAnnual, today);

        return (
          <View key={row.key} style={styles.card}>
            <Field
              label={`Название даты ${index + 1}`}
              value={row.title}
              onChangeText={(value) => onChange(row.key, { title: value })}
              placeholder="День рождения, годовщина…"
              hint="Свободный текст: своего списка поводов приложение не навязывает."
              error={errorAt(index, 'title')}
            />

            {suggestions.length > 0 ? (
              <View style={styles.suggestions}>
                <Text style={styles.suggestionLabel}>Подсказки из сохранённых названий:</Text>
                <View style={styles.suggestionRow}>
                  {suggestions.slice(0, 6).map((suggestion) => (
                    <ChoiceButton
                      key={suggestion.id}
                      label={suggestion.text}
                      accessibilityLabel={`Подставить название ${suggestion.text}`}
                      onPress={() => onChange(row.key, { title: suggestion.text })}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <DatePicker
              label="Дата события"
              value={row.date === '' ? null : row.date}
              onChange={(value) => onChange(row.key, { date: value })}
              error={errorAt(index, 'date')}
            />

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Каждый год</Text>
              <Switch
                accessibilityLabel={`Дата ${index + 1}: повторять каждый год`}
                value={row.isAnnual}
                onValueChange={(value) => onChange(row.key, { isAnnual: value })}
              />
            </View>
            <Text style={styles.hint}>
              {row.isAnnual ? DATE_REPEAT_LABELS.annual : DATE_REPEAT_LABELS.once}
              {occurrence !== null && !occurrence.isPast
                ? ` · Ближайшее вхождение: ${occurrence.label}`
                : ''}
            </Text>

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Напомнить заранее</Text>
              <Switch
                accessibilityLabel={`Дата ${index + 1}: напомнить заранее`}
                value={row.reminderEnabled}
                onValueChange={(value) =>
                  value ? onEnableReminder(row.key) : onDisableReminder(row.key)
                }
              />
            </View>

            {row.reminderEnabled ? (
              <Field
                label="За сколько дней напомнить"
                value={row.reminderDaysBefore}
                onChangeText={(value) => onChange(row.key, { reminderDaysBefore: value })}
                keyboardType="number-pad"
                placeholder="0"
                hint="0 — в сам день. Например, 3 — за три дня."
                error={errorAt(index, 'days')}
              />
            ) : null}

            <View style={styles.controls}>
              <ChoiceButton
                label="Удалить дату"
                tone="danger"
                accessibilityLabel={`Удалить значимую дату ${index + 1}`}
                onPress={() => onRemove(row.key)}
              />
            </View>
          </View>
        );
      })}

      <ChoiceButton label="Добавить значимую дату" onPress={onAdd} />
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    section: { gap: spacing.sm },
    sectionTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.cocoa700, lineHeight: 20 },
    empty: { fontSize: fontSize.small, color: theme.palette.textMuted },
    card: {
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
    },
    suggestions: { gap: spacing.xs },
    suggestionLabel: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    suggestionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: 44,
    },
    switchLabel: { flexShrink: 1, fontSize: fontSize.body, color: theme.palette.cocoa900 },
    controls: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });

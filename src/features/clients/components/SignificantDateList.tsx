import { StyleSheet, Text, View } from 'react-native';

import type { ClientSignificantDateView } from '@/data/repositories/clients';
import { DATE_REPEAT_LABELS, occurrenceLabel, significantDateReminder } from '../clientDetail';
import { formatLongDate, type DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Значимые даты клиента с ближайшим вхождением и состоянием напоминания (§5
 * `plans/STAGE-3-CLIENTS.md`).
 *
 * Для каждой даты показываем название (свободный текст — решения №7–№8, без
 * встроенного перечня), правило повторения, ближайшее вхождение и честный
 * статус напоминания: включено ли, когда сработает и сработает ли вообще.
 * Название и дату правят в форме, поэтому кнопка ведёт туда же, где живёт
 * управление напоминанием.
 */

export type SignificantDateListProps = {
  dates: readonly ClientSignificantDateView[];
  today: DateOnly;
  /** Открывает форму: значимые даты и напоминания правятся в ней. */
  onManage: () => void;
};

export function SignificantDateList({ dates, today, onManage }: SignificantDateListProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (dates.length === 0) {
    return (
      <Card>
        <Text style={styles.blockTitle}>Значимые даты</Text>
        <Text style={styles.meta}>
          Дней рождения и других поводов пока нет. Добавьте их — приложение напомнит заранее.
        </Text>
        <Button
          title="Добавить значимую дату"
          variant="secondary"
          onPress={onManage}
          style={styles.inlineAction}
        />
      </Card>
    );
  }

  return (
    <Card>
      <Text style={styles.blockTitle}>Значимые даты</Text>
      {dates.map((record) => {
        const occurrence = occurrenceLabel(record.date, record.isAnnual, today);
        const reminder = significantDateReminder(record, today);
        const repeat = record.isAnnual ? DATE_REPEAT_LABELS.annual : DATE_REPEAT_LABELS.once;

        return (
          <View key={record.id} style={styles.row}>
            <Text style={styles.title}>{record.title}</Text>
            <Text style={styles.meta}>
              {repeat} · {formatLongDate(record.date)}
              {occurrence.isPast ? '' : ` · Ближайшее: ${occurrence.label}`}
              {occurrence.isPast ? ' · Прошло' : ''}
            </Text>
            <Text style={[styles.reminder, !reminder.enabled && styles.reminderOff]}>
              {reminder.label}
            </Text>
          </View>
        );
      })}
      <Button
        title="Изменить даты и напоминания"
        variant="secondary"
        onPress={onManage}
        style={styles.inlineAction}
      />
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    meta: {
      marginTop: spacing.xs,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
    title: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    row: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
      gap: spacing.xs,
    },
    reminder: { fontSize: fontSize.small, color: theme.palette.success },
    reminderOff: { color: theme.palette.textMuted },
    inlineAction: { marginTop: spacing.md, borderRadius: radius.md },
  });

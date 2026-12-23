/**
 * Выбор периода на экране «Финансы» (этап 5, фаза 5.4, §7.2).
 *
 * Компонент презентационный: он сообщает о выборе варианта и границах,
 * а нормализацию периода делает домен [`normalizePeriod()`](../../../domain/finance.ts:120).
 * Для произвольного диапазона границы выбираются существующим
 * [`DatePicker`](../../../ui/DatePicker.tsx:24) — второго выбора даты не заводим.
 */

import { StyleSheet, Text, View } from 'react-native';

import type { FinancePeriod, FinancePeriodKind } from '@/domain/finance';
import type { DateOnly } from '@/lib/dates';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { DatePicker } from '@/ui/DatePicker';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { FINANCE_PERIOD_OPTIONS, periodOptionLabel, periodRangeLabel } from '../financeView';

export type PeriodSelectorProps = {
  /** Выбранный вариант периода. */
  kind: FinancePeriodKind;
  /** Нормализованные доменом границы периода. */
  period: FinancePeriod;
  /** Выбранный день-опора для day/week/month/year (по нему считаются границы). */
  anchor: DateOnly;
  busy?: boolean;
  onSelectKind: (kind: FinancePeriodKind) => void;
  onSelectAnchor: (date: DateOnly) => void;
  /** Правка границ произвольного диапазона. */
  onSelectFrom: (date: DateOnly) => void;
  onSelectTo: (date: DateOnly) => void;
};

export function PeriodSelector({
  kind,
  period,
  anchor,
  busy = false,
  onSelectKind,
  onSelectAnchor,
  onSelectFrom,
  onSelectTo,
}: PeriodSelectorProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Card>
      <Text style={styles.title}>Период</Text>

      <View style={styles.chips}>
        {FINANCE_PERIOD_OPTIONS.map((option) => (
          <Chip
            key={option.kind}
            label={option.label}
            selected={kind === option.kind}
            accessibilityLabel={`Период: ${periodOptionLabel(option.kind)}`}
            accessibilityHint={option.hint}
            onPress={() => onSelectKind(option.kind)}
          />
        ))}
      </View>

      <Text style={styles.range}>{periodRangeLabel(period)}</Text>

      {kind === 'custom' ? (
        <View style={styles.dates}>
          <DatePicker
            label="Начало"
            value={period.from}
            onChange={onSelectFrom}
            maxDate={period.to}
            disabled={busy}
            format="dots"
          />
          <DatePicker
            label="Конец"
            value={period.to}
            onChange={onSelectTo}
            minDate={period.from}
            disabled={busy}
            format="dots"
          />
        </View>
      ) : (
        <View style={styles.anchor}>
          <DatePicker
            label="День-опора периода"
            value={anchor}
            onChange={onSelectAnchor}
            disabled={busy}
            format="long"
          />
          <Text style={styles.hint}>От этого дня считаются границы недели, месяца и года.</Text>
        </View>
      )}
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    range: {
      marginTop: spacing.md,
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    dates: { marginTop: spacing.md, gap: spacing.md },
    anchor: { marginTop: spacing.md, gap: spacing.xs },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted },
  });

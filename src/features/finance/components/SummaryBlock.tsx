/**
 * Сводка периода (этап 5, фаза 5.4, §7.2).
 *
 * Показывает выручку изделий ОТДЕЛЬНО от доставки, получено, остаток, средний
 * чек и число заказов. Строки считает чистая модель [`summaryLines()`](../financeView.ts:141)
 * из готовой доменной сводки: вторых формул нет.
 */

import { StyleSheet, Text, View } from 'react-native';

import type { FinanceSummary } from '@/domain/finance';
import { Card } from '@/ui/Card';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { MoneyLineRow } from './MoneyLineRow';
import { basisLabel, ordersCountText, summaryLines } from '../financeView';

export type SummaryBlockProps = {
  summary: FinanceSummary;
};

export function SummaryBlock({ summary }: SummaryBlockProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Card>
      <Text style={styles.title}>Сводка</Text>
      {/* ПЕРЕСМОТР (правка №3, EDIT-32 §4.3): второе предложение убрано. */}
      <Text style={styles.hint}>Период считается {basisLabel(summary.basis)}.</Text>

      <View style={styles.lines}>
        {summaryLines(summary).map((line) => (
          <MoneyLineRow key={line.key} line={line} />
        ))}
      </View>

      <Text style={styles.count}>{ordersCountText(summary)}</Text>
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: {
      marginTop: spacing.xs,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
    lines: {
      marginTop: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
    },
    count: {
      marginTop: spacing.md,
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
  });

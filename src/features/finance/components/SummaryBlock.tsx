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
import { fontSize, palette, spacing } from '@/ui/theme';

import { MoneyLineRow } from './MoneyLineRow';
import { basisLabel, ordersCountText, summaryLines } from '../financeView';

export type SummaryBlockProps = {
  summary: FinanceSummary;
};

export function SummaryBlock({ summary }: SummaryBlockProps) {
  return (
    <Card>
      <Text style={styles.title}>Сводка</Text>
      <Text style={styles.hint}>
        Период считается {basisLabel(summary.basis)}. Изделия и доставка показаны отдельно.
      </Text>

      <View style={styles.lines}>
        {summaryLines(summary).map((line) => (
          <MoneyLineRow key={line.key} line={line} />
        ))}
      </View>

      <Text style={styles.count}>{ordersCountText(summary)}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: fontSize.subtitle, fontWeight: '600', color: palette.cocoa900 },
  hint: {
    marginTop: spacing.xs,
    fontSize: fontSize.small,
    color: palette.textMuted,
    lineHeight: 20,
  },
  lines: {
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  count: {
    marginTop: spacing.md,
    fontSize: fontSize.body,
    fontWeight: '600',
    color: palette.cocoa700,
  },
});

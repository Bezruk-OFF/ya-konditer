/**
 * Расходы периода по категориям и ввод общих расходов (этап 5, фаза 5.4, §7.2).
 *
 * Блок показывает суммы по ВСЕМ категориям `EXPENSE_CATEGORIES`, включая нулевые:
 * сводке нужна полная картина «где ноль». Здесь же правят **общие** расходы
 * периода (строки без заказа) — затраты конкретных заказов вводятся в карточке.
 *
 * Категории и строки считает чистая модель [`expenseCategoryRows()`](../financeView.ts:340).
 * Запись выполняет экран через [`useSaveExpense()`](../hooks.ts:274): после
 * мутации стор помечает сводку устаревшей, и цифры перечитываются (§7.1).
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ExpenseCategory } from '@/domain/finance';
import { formatKopecks } from '@/domain/money';
import type { ExpenseView } from '@/data/repositories/expenses';
import { formatShortDate } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { expenseCategoryLabel, expenseCategoryRows } from '../financeView';

export type ExpensesBlockProps = {
  /** Разбивка расходов периода по категориям (включая нули). */
  byCategory: Record<ExpenseCategory, number>;
  /** Итог расходов периода: общие + затерянные на заказах. */
  total: number;
  /** Общие расходы периода — строки, которые правятся здесь. */
  rows: readonly ExpenseView[];
  isLoading: boolean;
  onChangePeriod?: () => void;
  onAdd: () => void;
  onEdit: (expense: ExpenseView) => void;
  onRemove: (expense: ExpenseView) => void;
};

export function ExpensesBlock({
  byCategory,
  total,
  rows,
  isLoading,
  onChangePeriod,
  onAdd,
  onEdit,
  onRemove,
}: ExpensesBlockProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const categoryRows = expenseCategoryRows(byCategory);

  return (
    <Card>
      <View style={styles.head}>
        <Text style={styles.title}>Расходы периода</Text>
        <MoneyText value={total} tone={total > 0 ? 'default' : 'muted'} size="title" />
      </View>
      <Text style={styles.hint}>
        Включая затраты заказов (упаковка, декор). Здесь вы добавляете только общие расходы —
        например, аренду или рекламу.
      </Text>

      <View style={styles.categories}>
        {categoryRows.map((row) => (
          <View key={row.category} style={styles.categoryRow}>
            <Text style={[styles.categoryLabel, row.isEmpty && styles.categoryLabelEmpty]}>
              {row.label}
            </Text>
            <MoneyText value={row.value} tone={row.isEmpty ? 'muted' : 'default'} size="body" />
          </View>
        ))}
      </View>

      <Text style={styles.subtitle}>Общие расходы периода</Text>

      {isLoading ? (
        <Text style={styles.meta}>Загружаем расходы…</Text>
      ) : rows.length === 0 ? (
        <EmptyState
          title="Общих расходов пока нет"
          description="Добавьте расход — аренду, рекламу, ингредиенты вне заказа. Он сразу попадёт в прибыль периода."
        />
      ) : (
        <View style={styles.list}>
          {rows.map((row) => (
            <View key={row.id} style={styles.row}>
              <View style={styles.info}>
                <Text style={styles.rowTitle}>{expenseCategoryLabel(row.category)}</Text>
                <Text style={styles.meta}>
                  {formatShortDate(row.date)}
                  {row.note !== null && row.note.trim() !== '' ? ` · ${row.note}` : ''}
                </Text>
              </View>
              <MoneyText value={row.amount} tone="default" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Изменить расход ${formatKopecks(row.amount)}`}
                hitSlop={hitSlopSize / 4}
                onPress={() => onEdit(row)}
                style={styles.action}
              >
                <Text style={styles.actionText}>Изменить</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Удалить расход ${formatKopecks(row.amount)}`}
                hitSlop={hitSlopSize / 4}
                onPress={() => onRemove(row)}
                style={styles.action}
              >
                <Text style={styles.removeText}>Удалить</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      <Button
        title="Добавить общий расход"
        variant="secondary"
        onPress={onAdd}
        style={styles.add}
      />

      {onChangePeriod !== undefined && total === 0 ? (
        <Text style={styles.footnote}>
          В выбранном периоде расходов нет. Можно выбрать другой период.
        </Text>
      ) : null}
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: {
      marginTop: spacing.xs,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
    categories: { marginTop: spacing.md, gap: spacing.xs },
    categoryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    categoryLabel: { fontSize: fontSize.body, color: theme.palette.cocoa700 },
    categoryLabelEmpty: { color: theme.palette.textMuted },
    subtitle: {
      marginTop: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
    list: { marginTop: spacing.sm, gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      flexWrap: 'wrap',
    },
    info: { flex: 1, minWidth: 120, gap: 2 },
    rowTitle: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    action: { minHeight: hitSlopSize, justifyContent: 'center' },
    actionText: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa500 },
    removeText: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.danger },
    add: { marginTop: spacing.lg },
    footnote: { marginTop: spacing.sm, fontSize: fontSize.small, color: theme.palette.textMuted },
  });

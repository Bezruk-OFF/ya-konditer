/**
 * Блок «Затраты заказа» в карточке заказа (этап 5, фаза 5.4, §7.3).
 *
 * Показывает строки затрат заказа (категория, сумма, дата, заметка) с
 * добавлением, правкой и удалением, а также итог затрат и полную себестоимость
 * (снимок себестоимости + затраты). Значения приходят из чистой модели
 * [`orderExpensesModel()`](../orderExpenses.ts:101) через хук
 * [`useOrderExpenses()`](../hooks.ts:181).
 *
 * Ключевой инвариант (решения №21, №29): затраты — это расходы кондитера,
 * а не доплата клиента. Поэтому блок НЕ меняет итог, оплаты и остаток заказа,
 * а блок маржи по изделиям и его подпись [`MARGIN_NOTE`](../../orders/orderCard.ts:116)
 * остаются нетронутыми. Упаковка — строка категории `packaging`, прочие
 * расходы — другие категории.
 */

import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatKopecks } from '@/domain/money';
import { formatShortDate } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import type { ExpenseView } from '@/data/repositories/expenses';

import { useOrderExpenses, useSaveExpense } from '../hooks';
import type { OrderExpensesSource } from '../hooks';
import { parseExpenseDraft, type ExpenseDraft } from '../expenseDraft';
import {
  expenseCategoryLabel,
  ORDER_EXPENSES_NOTE,
  ORDER_PROFIT_NOTE,
  orderExpenseLines,
} from '../financeView';
import { ExpenseFormSheet } from './ExpenseFormSheet';
import { MoneyLineRow } from './MoneyLineRow';

export type OrderExpensesBlockProps = {
  orderId: string;
  /** Поля заказа для модели: снимок себестоимости, итог, срок, платежи. */
  source: OrderExpensesSource;
  today: DateOnly;
};

export function OrderExpensesBlock({ orderId, source, today }: OrderExpensesBlockProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  // Хук читает закэшированные затраты заказа и считает чистую модель.
  const { model, settled, isLoading } = useOrderExpenses(orderId, source, today);
  const save = useSaveExpense();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseView | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const openAdd = () => {
    setEditing(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (row: {
    id: string;
    category: ExpenseView['category'];
    amount: number;
    date: DateOnly;
    note: string | null;
  }) => {
    // Форма принимает минимальный набор полей: строки модели усечены до него.
    setEditing({
      id: row.id,
      date: row.date,
      category: row.category,
      amount: row.amount,
      note: row.note,
      orderId,
      createdAt: '',
      updatedAt: '',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const submitRow = async (draft: ExpenseDraft, expenseId: string | null) => {
    const parsed = parseExpenseDraft(draft, { orderId, todayDate: today });
    if (parsed.input === null) return;

    setFormError(null);
    try {
      if (expenseId === null) await save.submit({ ...parsed.input, orderId });
      else await save.update(expenseId, parsed.input);
      setFormOpen(false);
      setEditing(null);
    } catch {
      setFormError('Не удалось сохранить затрату. Ввод сохранён — попробуйте ещё раз.');
    }
  };

  const removeRow = (id: string, amount: number) => {
    const runRemove = async () => {
      try {
        await save.remove(id);
      } catch {
        setFormError('Не удалось удалить затрату. Попробуйте ещё раз.');
      }
    };

    if (typeof Alert.alert !== 'function') {
      void runRemove();
      return;
    }

    Alert.alert('Удалить затрату?', `Строка на ${formatKopecks(amount)} будет удалена.`, [
      { text: 'Оставить', style: 'cancel' },
      { text: 'Удалить', style: 'destructive', onPress: () => void runRemove() },
    ]);
  };

  return (
    <View style={styles.block}>
      <Text style={styles.blockTitle}>Затраты заказа</Text>
      <Text style={styles.note}>{ORDER_EXPENSES_NOTE}</Text>

      {isLoading && !settled ? (
        <Text style={styles.meta}>Загружаем затраты…</Text>
      ) : model.rows.length === 0 ? (
        <EmptyState
          title="Затрат по заказу пока нет"
          description="Добавьте упаковку, декор или доставку — они войдут в полную себестоимость заказа и в прибыль периода."
        />
      ) : (
        <View style={styles.list}>
          {model.rows.map((row) => (
            <View key={row.id} style={styles.row}>
              <View style={styles.info}>
                <Text style={styles.rowTitle}>{expenseCategoryLabel(row.category)}</Text>
                <Text style={styles.meta}>
                  {formatShortDate(row.date)}
                  {row.note !== null && row.note.trim() !== '' ? ` · ${row.note}` : ''}
                </Text>
              </View>
              <Text style={styles.amount}>{formatKopecks(row.amount)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Изменить затрату ${formatKopecks(row.amount)}`}
                hitSlop={hitSlopSize / 4}
                onPress={() => openEdit(row)}
                style={styles.action}
              >
                <Text style={styles.actionText}>Изменить</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Удалить затрату ${formatKopecks(row.amount)}`}
                hitSlop={hitSlopSize / 4}
                onPress={() => removeRow(row.id, row.amount)}
                style={styles.action}
              >
                <Text style={styles.removeText}>Удалить</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      <View style={styles.lines}>
        {orderExpenseLines(model).map((line) => (
          <MoneyLineRow key={line.key} line={line} />
        ))}
        {/* Промежуточный расчёт налога и предварительной прибыли — справка, не факт. */}
        <Text style={styles.profitNote}>{ORDER_PROFIT_NOTE}</Text>
      </View>

      <Button
        title="Добавить затрату"
        variant="secondary"
        onPress={openAdd}
        style={styles.add}
        disabled={save.busy}
      />

      <ExpenseFormSheet
        visible={formOpen}
        title={editing === null ? 'Новая затрата заказа' : 'Изменить затрату'}
        expense={editing}
        orderId={orderId}
        today={today}
        busy={save.busy}
        error={formError}
        onClose={() => {
          if (save.busy) return;
          setFormOpen(false);
          setEditing(null);
        }}
        onSubmit={(draft) => void submitRow(draft, editing?.id ?? null)}
      />
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    block: {
      marginTop: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
      gap: spacing.xs,
    },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    note: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    list: { marginTop: spacing.sm, gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      flexWrap: 'wrap',
    },
    info: { flex: 1, minWidth: 120, gap: 2 },
    rowTitle: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    amount: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    action: { minHeight: hitSlopSize, justifyContent: 'center' },
    actionText: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa500 },
    removeText: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.danger },
    lines: {
      marginTop: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
    },
    profitNote: {
      marginTop: spacing.xs,
      fontSize: fontSize.caption,
      color: theme.palette.textMuted,
      lineHeight: 16,
    },
    add: { marginTop: spacing.md },
  });

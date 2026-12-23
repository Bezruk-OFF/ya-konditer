/**
 * Форма строки расхода (этап 5, фаза 5.4, §7.2, §7.3
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Один компонент обслуживает два места: ввод общих расходов периода на экране
 * «Финансы» и затраты заказа в карточке. Различие — только заголовок и `orderId`,
 * который подставляет вызывающий экран, поэтому форма не разрастается в две
 * почти одинаковые копии.
 *
 * Компонент презентационный: проверка ввода приходит из чистой модели
 * [`parseExpenseDraft()`](../expenseDraft.ts:83), запись выполняет экран через
 * [`useSaveExpense()`](../hooks.ts:274). Форма ничего не пишет в базу сама.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { DatePicker } from '@/ui/DatePicker';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  draftFromExpense,
  emptyExpenseDraft,
  parseExpenseDraft,
  type ExpenseDraft,
  type ExpenseRowLike,
} from '../expenseDraft';
import { EXPENSE_CATEGORY_OPTIONS, expenseCategoryLabel } from '../financeView';

export type ExpenseFormSheetProps = {
  visible: boolean;
  title: string;
  /** Строка для правки; `null` — добавление новой. */
  expense: ExpenseRowLike | null;
  /** Заказ, к которому относится строка; `null` — общий расход периода. */
  orderId: string | null;
  /** Сегодняшний день: подставляется, если дата не выбрана. */
  today: DateOnly;
  busy: boolean;
  /** Ошибка записи от репозитория; показывается текстом, ввод не теряется. */
  error?: string | null;
  onClose: () => void;
  onSubmit: (draft: ExpenseDraft) => void;
};

/**
 * Открывает форму только по требованию: при закрытии поля инициализируются
 * заново из переданной строки, а не сбрасываются эффектом — так ввод
 * не теряется и нет каскадных рендеров.
 */
export function ExpenseFormSheet({ visible, ...rest }: ExpenseFormSheetProps) {
  if (!visible) return null;
  return <ExpenseForm {...rest} />;
}

function ExpenseForm({
  title,
  expense,
  orderId,
  today,
  busy,
  error,
  onClose,
  onSubmit,
}: Omit<ExpenseFormSheetProps, 'visible'>) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState<ExpenseDraft>(() =>
    expense === null ? emptyExpenseDraft(today) : draftFromExpense(expense),
  );
  const [attempted, setAttempted] = useState(false);

  const result = parseExpenseDraft(draft, { orderId, todayDate: today });
  const amountError = attempted ? result.amountError : null;
  const dateError = attempted ? result.dateError : null;

  const save = () => {
    setAttempted(true);
    if (result.input === null) return;
    onSubmit(draft);
  };

  return (
    <Sheet
      visible
      title={title}
      onClose={busy ? () => undefined : onClose}
      dismissible={!busy}
      footer={
        <>
          <Button title="Сохранить" onPress={save} loading={busy} fullWidth />
          <Button title="Отмена" variant="secondary" onPress={onClose} disabled={busy} fullWidth />
        </>
      }
    >
      <Field
        label="Сумма, ₽"
        value={draft.amount}
        onChangeText={(amount) => setDraft((prev) => ({ ...prev, amount }))}
        keyboardType="decimal-pad"
        placeholder="Например, 500"
        hint={
          orderId === null
            ? 'Общий расход периода — например, аренда или реклама'
            : 'Затрата этого заказа — упаковка, декор, доставка'
        }
        error={amountError ?? undefined}
        disabled={busy}
        required
      />

      <View style={styles.block}>
        <Text style={styles.label}>Категория</Text>
        <View style={styles.chips}>
          {EXPENSE_CATEGORY_OPTIONS.map((option) => {
            const selected = draft.category === option.category;
            return (
              <Pressable
                key={option.category}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={option.label}
                disabled={busy}
                onPress={() => setDraft((prev) => ({ ...prev, category: option.category }))}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.hint}>Выбрана категория: {expenseCategoryLabel(draft.category)}</Text>
      </View>

      <DatePicker
        label="Дата расхода"
        value={draft.date === '' ? null : draft.date}
        onChange={(date) => setDraft((prev) => ({ ...prev, date }))}
        disabled={busy}
        error={dateError ?? undefined}
        format="long"
      />

      <Field
        label="Заметка"
        value={draft.note}
        onChangeText={(note) => setDraft((prev) => ({ ...prev, note }))}
        placeholder="Необязательно: за что потрачено"
        multiline
        disabled={busy}
      />

      {error !== null && error !== undefined ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    block: { gap: spacing.sm },
    label: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
      minHeight: hitSlopSize,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
    },
    chipSelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.caramel,
    },
    chipLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    chipLabelSelected: { color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
  });

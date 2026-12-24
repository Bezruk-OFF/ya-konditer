import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useState } from 'react';

import type { BalanceOrder } from '@/domain/balance';
import { formatKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import { PAYMENT_METHODS } from '@/data/schema';
import type { PaymentMethod } from '@/data/schema';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { parsePaymentAmount, previewPaymentBalance } from '../orderCard';
import { formatDateTime } from '@/lib/dates';

/**
 * Нижняя форма доплаты (§6 `plans/STAGE-2-ORDERS.md`).
 *
 * Предлагает остаток суммой по умолчанию, если он положителен, и текущий момент
 * как дату оплаты. Сохраняется фактический платёж, а не «обещали заплатить»:
 * сумму и способ вводит кондитер. Ошибка суммы не отправляет форму; закрытие
 * панели отменяет ввод без записи.
 *
 * Реализация — обычный `Modal` React Native, чтобы не добавлять зависимость
 * вне объёма подзадачи; поведение (проверка суммы, блокировка на сохранении,
 * отмена без записи) соответствует контракту публичного [`Sheet`](../../../ui/Sheet.tsx:1).
 *
 * ПЕРЕСМОТР (EDIT-22, §2.2/§3): реакция на системную клавиатуру приведена в
 * соответствие [`Sheet`](../../../ui/Sheet.tsx:109) — содержимое обёрнуто в
 * `KeyboardAvoidingView` + `ScrollView`, а контейнер получил `maxHeight`/
 * `flexShrink`. Раньше при поднятой клавиатуре окно сдвигалось целиком и верх
 * формы (заголовок и поле «Сумма») уходил за экран — ввод был не виден.
 */

/** Подписи способов оплаты. */
const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Наличные',
  card: 'Карта',
  sbp: 'СБП',
  other: 'Другое',
};

export type PaymentSheetProps = {
  visible: boolean;
  /** Остаток к оплате: предлагаемая сумма по умолчанию, если положителен. */
  due: Kopecks;
  /** Вход доменного баланса: превью после платежа считается той же формулой. */
  balanceOrder: BalanceOrder;
  /** Локальный сегодняшний день для доменного расчёта превью. */
  today: DateOnly;
  /** Идёт запись платежа. */
  busy: boolean;
  /** Ошибка записи; показывается текстом, ввод не теряется. */
  error?: string | null;
  onClose: () => void;
  onSubmit: (input: { amount: Kopecks; method: PaymentMethod; note: string | null }) => void;
};

/** Сумма по умолчанию: положительный остаток в рублях без разделителей, иначе пусто. */
function initialAmount(due: Kopecks): string {
  return due > 0 ? formatKopecks(due, { withSymbol: false }).replace(/\u00A0/g, '') : '';
}

/**
 * Управляемая форма доплаты.
 *
 * Пока лист не открыт, форма не смонтирована: при открытии поля
 * инициализируются подсказкой текущей карточки (остатком), а не сбрасываются
 * эффектом — так ввод не теряется и нет каскадных рендеров.
 */
export function PaymentSheet({ visible, ...rest }: PaymentSheetProps) {
  if (!visible) return null;
  return <PaymentForm {...rest} />;
}

function PaymentForm({
  due,
  balanceOrder,
  today,
  busy,
  error,
  onClose,
  onSubmit,
}: Omit<PaymentSheetProps, 'visible'>) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и подсказки полей — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [amount, setAmount] = useState(() => initialAmount(due));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  const parsed = parsePaymentAmount(amount);
  const amountInvalid = touched && parsed.error !== null;
  // Превью считается тем же доменным расчётом, что и фактический баланс после
  // записи: копия входа с предлагаемым платежом (§7).
  const preview =
    parsed.amount === null ? null : previewPaymentBalance(balanceOrder, parsed.amount, today);

  const save = () => {
    setTouched(true);
    if (parsed.error !== null || parsed.amount === null) return;

    const trimmedNote = note.trim();
    onSubmit({
      amount: parsed.amount,
      method,
      note: trimmedNote === '' ? null : trimmedNote,
    });
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      {/* ПЕРЕСМОТР (EDIT-22): подъём/прокрутка при клавиатуре — образец публичного Sheet. */}
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.content}
          >
            <Text style={styles.title}>Добавить оплату</Text>
            <Text style={styles.hint}>
              Остаток к оплате: {formatKopecks(due)}. Сохраняется фактически полученная сумма.
            </Text>

            <Text style={styles.label}>Сумма, ₽</Text>
            <TextInput
              accessibilityLabel="Сумма оплаты"
              placeholder="Например, 500"
              placeholderTextColor={theme.palette.textMuted}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              style={[styles.input, amountInvalid && styles.inputError]}
              editable={!busy}
            />
            {amountInvalid ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {parsed.error}
              </Text>
            ) : preview !== null ? (
              <Text style={styles.hint}>
                После платежа: остаток {formatKopecks(preview.due)}
                {preview.overpaid > 0 ? `, переплата ${formatKopecks(preview.overpaid)}` : ''}.
              </Text>
            ) : null}

            <Text style={styles.label}>Способ</Text>
            <View style={styles.methods}>
              {PAYMENT_METHODS.map((candidate) => (
                <Pressable
                  key={candidate}
                  accessibilityRole="button"
                  accessibilityState={{ selected: method === candidate }}
                  accessibilityLabel={METHOD_LABELS[candidate]}
                  disabled={busy}
                  onPress={() => setMethod(candidate)}
                  style={[styles.method, method === candidate && styles.methodSelected]}
                >
                  <Text
                    style={[styles.methodLabel, method === candidate && styles.methodLabelSelected]}
                  >
                    {METHOD_LABELS[candidate]}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Заметка (необязательно)</Text>
            <TextInput
              accessibilityLabel="Заметка к платежу"
              placeholder="Комментарий"
              placeholderTextColor={theme.palette.textMuted}
              value={note}
              onChangeText={setNote}
              style={styles.input}
              editable={!busy}
            />

            {error !== null && error !== undefined ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}

            <View style={styles.actions}>
              <Button title="Сохранить платёж" onPress={save} loading={busy} fullWidth />
              <Button
                title="Отмена"
                variant="secondary"
                onPress={onClose}
                disabled={busy}
                fullWidth
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Текущий момент в ISO-8601 UTC для даты оплаты. */
export function currentIsoDateTime(): string {
  return new Date().toISOString();
}

/** Подпись момента оплаты для истории. */
export function paymentMomentLabel(value: string): string {
  return formatDateTime(value);
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: theme.palette.overlay,
    },
    // ПЕРЕСМОТР (EDIT-22, §3): контейнер ограничен по высоте и может сжиматься,
    // чтобы при поднятой клавиатуре прокручивалось содержимое, а не вылезала форма.
    sheet: {
      width: '100%',
      maxHeight: '91%',
      flexShrink: 1,
      backgroundColor: theme.palette.background,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
    },
    content: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.sm,
    },
    title: { fontSize: fontSize.subtitle, fontWeight: '700', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    label: {
      marginTop: spacing.sm,
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
    input: {
      backgroundColor: theme.palette.surface,
      borderColor: theme.palette.borderStrong,
      borderWidth: 1,
      borderRadius: radius.md,
      color: theme.palette.cocoa900,
      fontSize: fontSize.body,
      minHeight: hitSlopSize,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    inputError: { borderColor: theme.palette.danger },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
    methods: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    method: {
      backgroundColor: theme.palette.surface,
      borderColor: theme.palette.borderStrong,
      borderWidth: 1,
      borderRadius: radius.pill,
      minHeight: hitSlopSize,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    methodSelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.caramel,
    },
    methodLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    methodLabelSelected: { color: theme.palette.cocoa900 },
    actions: { marginTop: spacing.md, gap: spacing.sm },
  });

import { StyleSheet, Text, View } from 'react-native';

import { ORDER_STATUS_LABELS, toSimpleStatus } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import { fontSize, radius, spacing } from '@/ui/theme';
import { useTheme } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

/**
 * Значок статуса заказа (§6 `plans/STAGE-2-ORDERS.md`).
 *
 * Текст берётся из [`ORDER_STATUS_LABELS`](../../domain/orderStatus.ts:55) —
 * единственного места, где статус превращается в подпись. Цвет здесь только
 * визуально различает состояния и не является правилом перехода: набор
 * доступных действий определяет автомат статусов, а не этот знак.
 *
 * Значок не смешивает статус заказа с признаком оплаты: деньги показывают
 * отдельные строки карточки.
 */

export type StatusBadgeProps = {
  status: OrderStatus;
};

/**
 * Цвет фона и текста для каждого статуса: различие, а не правило.
 * Фабрика вместо модульной константы: значения берутся из runtime-темы
 * (этап D, EDIT-8 §5.2).
 */
const createTones = (
  theme: ThemeValue,
): Record<OrderStatus, { background: string; text: string }> => ({
  new: { background: theme.palette.infoSoft, text: theme.palette.info },
  confirmed: { background: theme.palette.caramelSoft, text: theme.palette.cocoa700 },
  in_progress: { background: theme.palette.warningSoft, text: theme.palette.warning },
  ready: { background: theme.palette.successSoft, text: theme.palette.success },
  delivered: { background: theme.palette.surfaceMuted, text: theme.palette.success },
  cancelled: { background: theme.palette.dangerSoft, text: theme.palette.danger },
});

export function StatusBadge({ status }: StatusBadgeProps) {
  // Значок показывает простой режим: сохранённые `new`, `confirmed`, `ready`
  // отображаются как «В работе» (см. `toSimpleStatus`). Цвет и текст берутся
  // по видимому статусу, само сохранённое значение не меняется.
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const tone = createTones(theme)[toSimpleStatus(status)];

  return (
    <View style={[styles.badge, { backgroundColor: tone.background }]}>
      <Text style={[styles.label, { color: tone.text }]}>
        {ORDER_STATUS_LABELS[toSimpleStatus(status)]}
      </Text>
    </View>
  );
}

/** Стили-фабрика: размеры статические, форма кэшируется по теме. */
const createStyles = (theme: ThemeValue) => {
  void theme;
  return StyleSheet.create({
    badge: {
      alignSelf: 'flex-start',
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
    },
    label: {
      fontSize: fontSize.small,
      fontWeight: '600',
    },
  });
};

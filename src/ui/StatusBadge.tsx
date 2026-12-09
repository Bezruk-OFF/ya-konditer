import { StyleSheet, Text, View } from 'react-native';

import { ORDER_STATUS_LABELS, toSimpleStatus } from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import { fontSize, palette, radius, spacing } from '@/ui/theme';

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

/** Цвет фона и текста для каждого статуса: различие, а не правило. */
const TONES: Record<OrderStatus, { background: string; text: string }> = {
  new: { background: palette.infoSoft, text: palette.info },
  confirmed: { background: palette.caramelSoft, text: palette.cocoa700 },
  in_progress: { background: palette.warningSoft, text: palette.warning },
  ready: { background: palette.successSoft, text: palette.success },
  delivered: { background: palette.surfaceMuted, text: palette.success },
  cancelled: { background: palette.dangerSoft, text: palette.danger },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  // Значок показывает простой режим: сохранённые `new`, `confirmed`, `ready`
  // отображаются как «В работе» (см. `toSimpleStatus`). Цвет и текст берутся
  // по видимому статусу, само сохранённое значение не меняется.
  const simple = toSimpleStatus(status);
  const tone = TONES[simple];

  return (
    <View style={[styles.badge, { backgroundColor: tone.background }]}>
      <Text style={[styles.label, { color: tone.text }]}>{ORDER_STATUS_LABELS[simple]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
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

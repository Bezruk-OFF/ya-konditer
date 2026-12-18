import { StyleSheet, Text, View } from 'react-native';

import { CLIENT_STATUS_LABELS } from '@/domain/clientStatus';
import type { ClientStatus } from '@/domain/clientStatus';
import { fontSize, palette, radius, spacing } from '@/ui/theme';

import { clientBadgeKinds } from '../clientBadge';

/**
 * Значок клиента: показывает **только** «Без заказов более 12 месяцев» и
 * «В архиве» (правка №3 `plans/EDIT-3-CLIENT-STATUS.md`).
 *
 * Текст статуса берётся из [`CLIENT_STATUS_LABELS`](../../../domain/clientStatus.ts:55) —
 * единственного места, где статус превращается в подпись. Полный статус
 * («Новый», «Текущий») домен продолжает считать: он нужен сортировке и будущим
 * фильтрам, но визуально не рисуется — решение №36 (§13 `plans/PLAN.md`).
 *
 * Архивность — отдельный признак, со статусом не смешивается: архивный клиент
 * показывается и в списке архивных, и в истории заказов (§2). «Новый» и
 * «Текущий» не показываются ничем: правило видимости живёт в
 * [`clientBadge.ts`](../clientBadge.ts:1), чтобы карточка и список не
 * дублировали условие.
 */

export type ClientStatusBadgeProps = {
  status: ClientStatus;
  /** Архивный клиент: показываем дополнительную пометку, статус не меняем. */
  archived?: boolean;
};

/** Единственный используемый тон: «Новый» и «Текущий» больше не рисуются. */
const STALE_TONE = { background: palette.warningSoft, text: palette.warning };

export function ClientStatusBadge({ status, archived = false }: ClientStatusBadgeProps) {
  const kinds = clientBadgeKinds(status, archived);
  if (kinds.length === 0) return null;

  return (
    <View style={styles.row}>
      {kinds.includes('stale') ? (
        <View style={[styles.badge, { backgroundColor: STALE_TONE.background }]}>
          <Text style={[styles.label, { color: STALE_TONE.text }]}>
            {CLIENT_STATUS_LABELS.stale}
          </Text>
        </View>
      ) : null}
      {kinds.includes('archived') ? (
        <View style={[styles.badge, styles.archived]}>
          <Text style={[styles.label, styles.archivedLabel]}>В архиве</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  archived: { backgroundColor: palette.surfaceMuted },
  label: { fontSize: fontSize.small, fontWeight: '600' },
  archivedLabel: { color: palette.textMuted },
});

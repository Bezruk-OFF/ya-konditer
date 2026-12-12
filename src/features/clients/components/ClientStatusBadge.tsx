import { StyleSheet, Text, View } from 'react-native';

import { CLIENT_STATUS_LABELS } from '@/domain/clientStatus';
import type { ClientStatus } from '@/domain/clientStatus';
import { fontSize, palette, radius, spacing } from '@/ui/theme';

/**
 * Значок производного статуса клиента (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Текст берётся из [`CLIENT_STATUS_LABELS`](../../../domain/clientStatus.ts:55) —
 * единственного места, где статус превращается в подпись. Цвет здесь только
 * визуально различает состояния и не является правилом: сам статус считает
 * домен по истории заказов (решение №11), а не этот компонент.
 *
 * Архивность — отдельный признак, со статусом не смешивается: архивный клиент
 * показывается и в списке архивных, и в истории заказов (§2).
 */

export type ClientStatusBadgeProps = {
  status: ClientStatus;
  /** Архивный клиент: показываем дополнительную пометку, статус не меняем. */
  archived?: boolean;
};

/** Цвет фона и текста для каждого статуса: различие, а не правило. */
const TONES: Record<ClientStatus, { background: string; text: string }> = {
  new: { background: palette.infoSoft, text: palette.info },
  current: { background: palette.successSoft, text: palette.success },
  stale: { background: palette.warningSoft, text: palette.warning },
};

export function ClientStatusBadge({ status, archived = false }: ClientStatusBadgeProps) {
  const tone = TONES[status];

  return (
    <View style={styles.row}>
      <View style={[styles.badge, { backgroundColor: tone.background }]}>
        <Text style={[styles.label, { color: tone.text }]}>{CLIENT_STATUS_LABELS[status]}</Text>
      </View>
      {archived ? (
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

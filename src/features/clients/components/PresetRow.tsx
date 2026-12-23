import { StyleSheet, Text, View } from 'react-native';

import type { PresetSuggestion } from '@/data/repositories/presets';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { PRESET_ARCHIVED_LABEL, PRESET_UNTITLED_LABEL, presetUsageLabel } from '../presetMessages';

/**
 * Презентационная строка управления реестрами подсказок (правка №6 EDIT-11, §7.3).
 *
 * По образцу [`CategoryRow`](../../catalog/components/CategoryRow.tsx:38) из EDIT-10,
 * но со своими данными: показывает текст варианта и число использований, а для
 * архивной записи — пометку «В архиве» и приглушённый вид. Как и строка
 * категорий, ничего не знает про роутер и базу: она лишь сообщает экрану о
 * намерении «переименовать» или «убрать», а подтверждения и обновление кэша —
 * дело экрана.
 *
 * Архивной строке действия не показываются: восстановление в объём правки не
 * входит (§4.3), а репозиторий переименования/архивации архивную запись не
 * принимает. Вместо кнопок — подсказка, что вариант вернётся сам при повторном
 * сохранении того же текста.
 */

export type PresetRowProps = {
  /** Строка реестра: текст, счётчик использования и признак архивности. */
  row: PresetSuggestion;
  /** Открывает переименование варианта. */
  onRename: (row: PresetSuggestion) => void;
  /** Открывает подтверждение архивации варианта. */
  onArchive: (row: PresetSuggestion) => void;
  /** Блокирует действия, пока идёт запись: защита от двойного нажатия. */
  disabled?: boolean;
};

export function PresetRow({ row, onRename, onArchive, disabled = false }: PresetRowProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const text = row.text.trim() === '' ? PRESET_UNTITLED_LABEL : row.text;
  const usageLabel = presetUsageLabel(row.usageCount);

  return (
    <Card muted={row.archived}>
      <View style={styles.info}>
        <View style={styles.titleRow}>
          <Text
            style={[styles.name, row.archived && styles.nameArchived]}
            numberOfLines={2}
            accessibilityRole="text"
          >
            {text}
          </Text>
          {row.archived ? (
            <View style={styles.archiveBadge}>
              <Text style={styles.archiveBadgeText}>{PRESET_ARCHIVED_LABEL}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.usage}>{usageLabel}</Text>
      </View>

      {row.archived ? (
        <Text style={styles.archiveHint}>
          Вариант скрыт из подсказок. Он вернётся, если снова сохранить тот же текст.
        </Text>
      ) : (
        <View style={styles.actions}>
          <Button
            title="Переименовать"
            variant="secondary"
            disabled={disabled}
            onPress={() => onRename(row)}
          />
          <Button
            title="Убрать"
            variant="danger"
            disabled={disabled}
            onPress={() => onArchive(row)}
          />
        </View>
      )}
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    info: { gap: spacing.xs, minWidth: 0 },
    titleRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.sm,
    },
    name: {
      flexShrink: 1,
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    nameArchived: { color: theme.palette.textMuted },
    archiveBadge: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs / 2,
      borderRadius: 999,
      backgroundColor: theme.palette.holidaySoft,
    },
    archiveBadgeText: {
      fontSize: fontSize.caption,
      fontWeight: '600',
      color: theme.palette.holiday,
    },
    usage: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    archiveHint: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      lineHeight: 20,
      color: theme.palette.textMuted,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
  });

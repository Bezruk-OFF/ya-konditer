import { StyleSheet, Text, View } from 'react-native';

import { Field } from '@/ui/Field';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ChoiceButton } from './ChoiceButton';
import type { PhoneDraft } from '../../clientDraft';

/**
 * Редактор телефонов клиента (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * У клиента может быть ноль, один или несколько телефонов: каждый номер
 * редактируется и удаляется отдельно, один помечается предпочтительным для
 * быстрых действий. Признак «Основной» здесь — переключатель, а не чекбокс:
 * на телефоне крупная цель нажатия важнее плотности формы.
 */

export type PhoneEditorProps = {
  rows: readonly PhoneDraft[];
  /** Ошибка поля по индексу строки, если форма её нашла. */
  errorAt: (index: number) => string | undefined;
  onChange: (key: string, phone: string) => void;
  onRemove: (key: string) => void;
  /** Делает строку предпочтительной; остальные перестают ею быть. */
  onPrefer: (key: string) => void;
  onAdd: () => void;
};

export function PhoneEditor({
  rows,
  errorAt,
  onChange,
  onRemove,
  onPrefer,
  onAdd,
}: PhoneEditorProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Телефоны</Text>
      <Text style={styles.hint}>
        Можно добавить несколько номеров. Основной используется для быстрых действий и поиска.
      </Text>

      {rows.length === 0 ? (
        <Text style={styles.empty}>Телефонов пока нет. Добавьте хотя бы один, если он есть.</Text>
      ) : null}

      {rows.map((row, index) => (
        <View key={row.key} style={styles.card}>
          <Field
            label={`Телефон ${index + 1}`}
            value={row.phone}
            onChangeText={(value) => onChange(row.key, value)}
            placeholder="+7 913 000-00-00"
            keyboardType="phone-pad"
            hint={row.isPreferred ? 'Основной номер' : undefined}
            error={errorAt(index)}
          />
          <View style={styles.controls}>
            <ChoiceButton
              label={row.isPreferred ? 'Основной' : 'Сделать основным'}
              selected={row.isPreferred}
              accessibilityLabel={
                row.isPreferred
                  ? `Номер ${index + 1} уже основной`
                  : `Сделать номер ${index + 1} основным`
              }
              onPress={() => onPrefer(row.key)}
            />
            <ChoiceButton
              label="Удалить"
              tone="danger"
              accessibilityLabel={`Удалить телефон ${index + 1}`}
              onPress={() => onRemove(row.key)}
            />
          </View>
        </View>
      ))}

      <ChoiceButton label="Добавить телефон" onPress={onAdd} />
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    section: { gap: spacing.sm },
    sectionTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.cocoa700, lineHeight: 20 },
    empty: { fontSize: fontSize.small, color: theme.palette.textMuted },
    card: {
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
    },
    controls: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, minHeight: hitSlopSize },
  });

import { StyleSheet, Text, View } from 'react-native';

import { Field } from '@/ui/Field';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ChoiceButton } from './ChoiceButton';
import type { SocialDraft } from '../../clientDraft';

/**
 * Редактор соцсетей и текстовых контактов (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * У каждой записи свободное название площадки и ссылка. Ссылка **необязательна**:
 * старый `clients.messenger` без `http`/`https` мигрирует как текстовый контакт
 * (решение №9), поэтому такой контакт должен быть сохраняемым и видимым, но
 * не открываться как ссылка. Правило открытия живёт в
 * [`isHttpUrl`](../../clientDetail.ts:1).
 */

export type SocialEditorProps = {
  rows: readonly SocialDraft[];
  errorAt: (index: number, field: 'platform' | 'url') => string | undefined;
  onChange: (key: string, field: 'platform' | 'url', value: string) => void;
  onRemove: (key: string) => void;
  onAdd: () => void;
};

export function SocialEditor({ rows, errorAt, onChange, onRemove, onAdd }: SocialEditorProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Соцсети и контакты</Text>
      <Text style={styles.hint}>
        Например: «Телеграм @maria» или «Инстаграм» со ссылкой. Ссылка должна начинаться с http://
        или https://.
      </Text>

      {rows.length === 0 ? <Text style={styles.empty}>Ссылок и контактов пока нет.</Text> : null}

      {rows.map((row, index) => (
        <View key={row.key} style={styles.card}>
          <Field
            label={`Название ${index + 1}`}
            value={row.platform}
            onChangeText={(value) => onChange(row.key, 'platform', value)}
            placeholder="Телеграм, Ватсап, Инстаграм…"
            hint="Свободный текст: как вам удобно называть контакт."
            error={errorAt(index, 'platform')}
          />
          <Field
            label="Ссылка"
            value={row.url}
            onChangeText={(value) => onChange(row.key, 'url', value)}
            placeholder="https://…"
            hint="Необязательно. Без ссылки контакт сохранится как текст."
            error={errorAt(index, 'url')}
          />
          <View style={styles.controls}>
            <ChoiceButton
              label="Удалить"
              tone="danger"
              accessibilityLabel={`Удалить контакт ${index + 1}`}
              onPress={() => onRemove(row.key)}
            />
          </View>
        </View>
      ))}

      <ChoiceButton label="Добавить контакт" onPress={onAdd} />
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
    controls: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });
